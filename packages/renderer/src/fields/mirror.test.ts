import { describe, expect, it } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import { daylight as daylightAt, solarPosition } from '../life/sun';
import { moonlight } from '../life/moon';
import { LETTERS } from '../shaders/ascii';
import { letters } from '../shaders/drawings';
import { altitudeOf, dateOf, mirrorGlsl, mirrorUniforms, SKIES, skyAt, wayToMoon } from './mirror';

const PLACE = { lng: 123.2, lat: 13.62 };
/** The day of a full moon, in the city's own time. */
const MIDNIGHT = Date.UTC(2026, 11, 23, 16) / 1000;
/** The same day by the calendar, and one in June, which a visitor may look at the fields in. */
const CALENDAR = { year: 2026, dayOfYear: 357 };
const JUNE = { year: 2026, dayOfYear: 165 };
const at = (hour: number) => ({ minutes: hour * 60, midnight: MIDNIGHT, calendar: JUNE });

type Rgb = [number, number, number];
const colors = (flat: readonly number[]) =>
  Array.from({ length: flat.length / 3 }, (_, i) => flat.slice(3 * i, 3 * i + 3) as Rgb);
const light = ([r, g, b]: Rgb) => 0.32 * r + 0.55 * g + 0.13 * b;
/** How far a color is from gray. */
const vivid = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]!;

/** What the shader is given at an hour of that day, as the atlas has the sun, the moon and the light. */
function given(hour: number, weather: Partial<DrawingFrame['weather']> = {}, moon?: number) {
  const date = dateOf(at(hour), PLACE.lng);
  const position = solarPosition(date, PLACE.lng, PLACE.lat);
  return mirrorUniforms(
    {
      sun: position.altitude > 0 ? position : null,
      daylight: daylightAt(position.altitude),
      moon: moon ?? moonlight(date, PLACE.lng, PLACE.lat),
      weather: { rain: 0, wind: null, cloudCover: 0.2, ...weather },
      view: { camera: { ...PLACE, zoom: 19 } } as DrawingFrame['view'],
    },
    at(hour),
  );
}

describe('the sky in the water', () => {
  it('is blue by day, and at sunset gold toward the sun and blue away from it', () => {
    for (const [r, , b] of colors(skyAt(40, 0.3, 0).sky)) expect(b).toBeGreaterThan(r);
    const sunset = colors(skyAt(0, 0.3, 0).sky);
    const [gold, , rose, violet, blue] = sunset as [Rgb, Rgb, Rgb, Rgb, Rgb];
    expect(gold[0]).toBeGreaterThan(gold[1]);
    expect(gold[1]).toBeGreaterThan(gold[2]);
    expect(rose[0]).toBeGreaterThan(rose[2]);
    expect(violet[2]).toBeGreaterThan(violet[1]);
    expect(blue[2]).toBeGreaterThan(2 * blue[0]);
    for (const color of sunset) expect(vivid(color)).toBeGreaterThan(0.3);
  });

  it('fades as the sun goes down, a little at a time', () => {
    const falls = (all: readonly number[]) => all.every((v, i) => !i || v < all[i - 1]!);
    expect(falls(SKIES.map((sky) => sky.at))).toBe(true);
    const brightness = [0, -3, -6, -9, -14].map((altitude) => light(colors(skyAt(altitude, 0.3, 0).sky)[1]!)); // prettier-ignore
    expect(falls(brightness)).toBe(true);
    let last = skyAt(30, 0.3, 1);
    for (let altitude = 30; altitude > -30; altitude -= 0.05) {
      const next = skyAt(altitude, 0.3, 1);
      const all = [...next.sky, ...next.clouds];
      const was = [...last.sky, ...last.clouds];
      expect(Math.max(...all.map((v, i) => Math.abs(v - was[i]!)))).toBeLessThan(0.02);
      for (const part of all) expect(part).toBeGreaterThan(0);
      last = next;
    }
    // By night no side of it is any brighter: nothing says then where the sun is.
    for (const color of colors(last.sky)) expect(light(color)).toBeCloseTo(light(colors(last.sky)[0]!), 9); // prettier-ignore
  });

  it('is gray under a closed sky, at sunset too', () => {
    for (const altitude of [30, 3, 0, -3]) {
      const [open, closed] = [0.5, 1].map((cover) => colors(skyAt(altitude, cover, 0).sky));
      for (const [i, color] of closed!.entries())
        expect(vivid(color)).toBeLessThan(0.35 * Math.max(0.3, vivid(open![i]!)));
    }
  });

  it('is brighter by a moon, but not while the sun still colors it', () => {
    expect(skyAt(0, 0.2, 1)).toEqual(skyAt(0, 0.2, 0));
    const [moonlit, dark] = [1, 0].map((moon) => light(colors(skyAt(-40, 0.2, moon).sky)[0]!));
    expect(moonlit).toBeGreaterThan(1.6 * dark!);
  });
});

describe('where its lights are', () => {
  it('knows how high the sun is by its light', () => {
    for (let altitude = -5.9; altitude < 6; altitude += 0.3)
      expect(altitudeOf(daylightAt(altitude))).toBeCloseTo(altitude, 6);
  });

  it('goes by today, in whatever month the fields are shown', () => {
    const minutes = 17.5 * 60;
    const now = '2026-12-24T09:30:00.000Z';
    expect(dateOf(at(17.5), PLACE.lng).toISOString()).toBe(now);
    // At an hour of the menu's: early and late on the same day in the city.
    for (const hour of [0.1, 12, 23.9]) {
      const time = MIDNIGHT + hour * 3600;
      expect(dateOf({ minutes, time, calendar: JUNE }, PLACE.lng).toISOString()).toBe(now);
    }
    // And with nothing else to go by.
    expect(dateOf({ minutes, calendar: CALENDAR }, PLACE.lng).toISOString()).toBe(now);
    expect(dateOf({ minutes: 60, calendar: { year: 2027, dayOfYear: 0 } }, -74).toISOString()).toBe('2027-01-01T06:00:00.000Z'); // prettier-ignore
  });

  it('keeps the sun where it went down, and has it on the other side at dawn', () => {
    const [before, after] = [given(17.35), given(17.4)];
    expect(dot(before.u_toward, after.u_toward)).toBeGreaterThan(0.9999);
    for (const hour of [17, 17.5, 17.8, 18]) expect(given(hour).u_toward[0]).toBeLessThan(-0.8);
    for (const hour of [5.5, 6, 6.3]) expect(given(hour).u_toward[0]).toBeGreaterThan(0.8);
  });

  it('has a full moon across from the sun', () => {
    for (const hour of [19, 21, 27, 29]) {
      const date = dateOf(at(hour), PLACE.lng);
      const way = wayToMoon(date, PLACE.lng, PLACE.lat);
      const azimuth = (solarPosition(date, PLACE.lng, PLACE.lat).azimuth * Math.PI) / 180;
      expect(Math.hypot(...way)).toBeCloseTo(1, 9);
      expect(dot(way, [-Math.sin(azimuth), Math.cos(azimuth)])).toBeGreaterThan(0.9);
    }
  });

  it('glitters with the sun until it is down, and later with the moon, never with both', () => {
    expect(given(17).u_orb[3]).toBeGreaterThan(0.9);
    expect(given(12).u_orb[3]).toBeLessThan(0.3);
    expect(given(21).u_orb[3]).toBeGreaterThan(0.8);
    expect(given(21, {}, 0).u_orb[3]).toBe(0);
    // One goes out before the other comes.
    const evening = Array.from({ length: 60 }, (_, i) => given(17.2 + i / 60).u_orb);
    const turn = evening.findIndex((orb) => orb[2]! === 1);
    expect(turn).toBeGreaterThan(5);
    for (const orb of evening.slice(turn - 1, turn + 1)) expect(orb[3]).toBeLessThan(0.05);
    for (const hour of [17, 21]) expect(given(hour, { cloudCover: 1 }).u_orb[3]).toBe(0);
  });

  it('has stars on a dark clear night only', () => {
    expect(given(21, {}, 0).u_stars).toBeCloseTo(1, 1);
    expect(given(21, {}, 1).u_stars).toBeLessThan(0.05);
    expect(given(21, { cloudCover: 1 }, 0).u_stars).toBe(0);
    expect(given(17.5, {}, 0).u_stars).toBe(0);
  });
});

describe('its text', () => {
  const code = letters(mirrorGlsl).replaceAll(/\/\/[^\n]*/g, '');

  it('asks for what it is given, in as many parts', () => {
    const parts = { float: 1, uint: 1, vec2: 2, vec3: 3, vec4: 4 };
    const asked = [...code.matchAll(/uniform (\w+) (\w+)(?:\[(\d)\])?;/g)].map(
      ([, type, name, many = '1']) => [name!, parts[type as keyof typeof parts] * +many] as const,
    );
    const sent = Object.entries(given(17.3)).map(([name, value]) => [name, [value].flat().length]);
    expect(Object.fromEntries(sent)).toEqual(Object.fromEntries(asked));
  });

  it('draws in flat characters, and the sun and the moon round', () => {
    const drawn = [...code.matchAll(/return ([^;]+);/g)]
      .map(([, text]) => text!)
      .filter((text) => /[?]/.test(text))
      .flatMap((text) => [...text.matchAll(/(?:^|[?:(] ?)(\d+)(?=$|[ :)])/g)].map(([, n]) => +n!));
    expect([...new Set(drawn.map((n) => LETTERS[n]!))].sort().join('')).toBe(` '()*+-.0=O^~`);
  });

  it('is still where nothing moves', () => {
    // The clock comes in only by whole steps and by the stars' twinkle, both the same at 0; all that the
    // wind carries, by how far it has.
    expect(code.match(/u_time/g)).toHaveLength(2);
    expect(code).toContain('floor(u_time * 4.0 + dice)');
    expect(code).toContain('sin(u_time * ');
    expect(code).toContain('u_wind > 0.0 ? min(u_wind, 1.0) * gustOver(');
  });
});
