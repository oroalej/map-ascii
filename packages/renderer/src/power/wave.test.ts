import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { DUSK, lampDayOf } from '../life/lamp-day';
import { LampState, type VisibleLamp } from '../life/lights';
import { glintOf } from './glint';
import type { Touch } from '../touch/touches';
import { alongStreet, LampWave, STRIKES, strikeAt, WAVE, type WaveScene } from './wave';

const MIDDLE = [123.18, 13.62] as const;
const { from } = localMetricProjection(MIDDLE);

/** A lamp `x` m east and `y` m north of the middle. */
const lamp = (
  street: number,
  x: number,
  y: number,
  more: Partial<VisibleLamp> = {},
): VisibleLamp => {
  const at = from([x, y]);
  return {
    lng: at[0],
    lat: at[1],
    center: at,
    pool: at,
    east: from([x + 12, y]),
    north: from([x, y + 12]),
    state: LampState.working,
    seed: 5,
    street,
    ...more,
  };
};
/** Streets that run east, 40 m apart, with a lamp every 30 m. */
const town = (streets = 6, each = 5) =>
  Array.from({ length: streets }, (_, s) =>
    Array.from({ length: each }, (_, i) => lamp(s + 1, (i - (each - 1) / 2) * 30, (s - 3) * 40)),
  ).flat();
const fixtureOf = ({ lng, lat, state, seed }: VisibleLamp): StreetFixture => ({
  kind: 'streetlight',
  base: [lng, lat],
  tip: [lng, lat],
  forward: [lng, lat],
  right: [lng, lat],
  roadCenter: [lng, lat],
  state,
  seed,
});

const [w, s] = from([-300, -300]),
  [e, n] = from([300, 300]);
function setup(lamps = town(), over: Partial<WaveScene> = {}) {
  const cue = vi.fn(),
    feel = vi.fn(),
    show = vi.fn<(glint: Touch) => void>();
  const wave = new LampWave({ cue, feel, show });
  const scene: WaveScene = {
    day: 1,
    lamps,
    bounds: [w, s, e, n],
    center: MIDDLE,
    zoom: 18,
    people: [],
    still: false,
    told: undefined,
    ...over,
  };
  let now = 1000;
  const frame = (ms = 50, more: Partial<WaveScene> = {}) =>
    wave.tick((now += ms), Object.assign(scene, more));
  /** Past the first moments of a year, in which nothing plays. */
  frame();
  for (let ms = 0; ms < WAVE.told; ms += 50) frame();
  /** The light of every lamp in every frame of so many ms. */
  const film = (ms: number, step = 50) =>
    Array.from({ length: Math.round(ms / step) }, () => {
      frame(step);
      return lightOf(wave, lamps);
    });
  return { wave, scene, frame, film, cue, feel, show };
}
const lightOf = (wave: LampWave, lamps: readonly VisibleLamp[]) => {
  const lit = new Map(wave.lit(lamps).map((one) => [`${one.lng} ${one.lat}`, one.level ?? 1]));
  return lamps.map(({ lng, lat }) => lit.get(`${lng} ${lat}`) ?? 0);
};
const headsOf = (wave: LampWave, fixtures: readonly StreetFixture[]) =>
  wave
    .fixtures(fixtures)
    .map((one) => (one.kind !== 'streetlight' || one.out ? 0 : (one.glow ?? 1)));
/** When each lamp first shines, ms into a film of them. */
const startsOf = (film: readonly number[][], step = 50) =>
  film[0]!.map((_, i) => film.findIndex((lights) => lights[i]! > 0) * step);

describe('a pick of the night by day', () => {
  it('lights street after street, each from one end, and all of it is steady in time', () => {
    const lamps = town();
    const { wave, frame, film } = setup(lamps);
    expect(lightOf(wave, lamps).every((light) => light === 0)).toBe(true);
    frame(50, { day: 0 });
    const lights = film(28_000);
    const starts = startsOf(lights);
    const streets = [0, 1, 2, 3, 4, 5].map((i) => starts.slice(i * 5, i * 5 + 5));
    const firsts = streets.map((street) => Math.min(...street)).sort((a, b) => a - b);
    // The first at once. An old tube or a lamp that blinks has no light on the ground at first.
    expect(firsts[0]).toBeLessThan(1500);
    expect(firsts.at(-1)).toBeGreaterThan(6000);
    expect(firsts.at(-1)).toBeLessThan(16_000);
    for (const street of streets) {
      const heads = [...street].sort((a, b) => a - b);
      expect([heads, [...heads].reverse()]).toContainEqual(street);
    }
    const steady = lights.findIndex((all) => all.every((light) => light === 1)) * 50;
    expect(steady).toBeGreaterThan(8000);
    expect(steady).toBeLessThan(28_000);
    // Then they are the very ones that were given.
    expect(wave.lit(lamps)).toBe(lamps);
  });

  it('has the first street in view begin within half a second, however far its light comes from', () => {
    // A long street whose middle is in view only: its light would take seconds to get there.
    const long = Array.from({ length: 60 }, (_, i) => lamp(7, (i - 30) * 30, 0));
    const { wave, frame } = setup(long, { bounds: [w, s, e, n].map((v, i) => MIDDLE[i % 2]! + (v - MIDDLE[i % 2]!) / 3) as never }); // prettier-ignore
    const hardware = long.map(fixtureOf);
    frame(50, { day: 0 });
    for (let ms = 0; ms < 500; ms += 50) frame();
    const near = headsOf(wave, hardware).filter((_, i) => Math.abs(i - 30) * 30 < 100);
    expect(near.some((head) => head > 0)).toBe(true);
    expect(near.some((head) => head === 0)).toBe(true);
    for (let ms = 0; ms < WAVE.on.longest; ms += 50) frame();
    expect(headsOf(wave, hardware).filter((head) => head > 0).length).toBeGreaterThan(45);
  });

  it('goes for a storm by day too, and back again faster, with no strike', () => {
    const lamps = town();
    const { wave, frame, film, scene } = setup(lamps);
    frame(50, { day: lampDayOf(1, true) });
    film(28_000);
    expect(lightOf(wave, lamps).every((light) => light === 1)).toBe(true);
    expect(wave.day(scene.day)).toBe(scene.day);
    frame(50, { day: 1 });
    // All lights are drawn as in the dark until the last lamp is off.
    expect(wave.day(1)).toBeLessThan(0.4);
    const lights = film(6000);
    const offs = lights[0]!.map((_, i) => lights.findIndex((all) => !all[i]) * 50);
    expect(Math.max(...offs) - Math.min(...offs)).toBeGreaterThan(1000);
    expect(Math.max(...offs)).toBeLessThan(5000);
    for (let i = 0; i < lamps.length; i++)
      for (let f = 1; f < lights.length; f++)
        expect(lights[f]![i]!).toBeLessThanOrEqual(lights[f - 1]![i]!);
    expect(wave.day(1)).toBe(1);
  });
});

describe('what never flashes', () => {
  const rises = (values: readonly number[]) =>
    values.flatMap((value, i) => (i && value > values[i - 1]! ? [i] : []));
  it.each([30, 60, 120])('has the ground only grow lighter, at %i frames a second', (fps) => {
    const lamps = town(6, 3);
    const { frame, film } = setup(lamps);
    frame(50, { day: 0 });
    const lights = film(24_000, 1000 / fps);
    // What never falls has risen once, also where the light of neighbors and of two streets meets.
    for (let i = 0; i < lamps.length; i++)
      for (let f = 1; f < lights.length; f++)
        expect(lights[f]![i]!).toBeGreaterThanOrEqual(lights[f - 1]![i]!);
  });

  it('has no head get brighter more than twice in any second', () => {
    for (const kind of Object.keys(STRIKES) as (keyof typeof STRIKES)[]) {
      const heads = Array.from({ length: 1000 }, (_, i) => strikeAt(kind, i * 10).head);
      const jumps = rises([0, ...heads]);
      for (const at of jumps)
        expect(jumps.filter((i) => i >= at && i < at + 100).length).toBeLessThanOrEqual(2);
      expect(strikeAt(kind, Infinity)).toEqual({ pool: 1, head: 1, tint: 0 });
      const pools = Array.from({ length: 1000 }, (_, i) => strikeAt(kind, i * 10).pool);
      expect(pools.every((pool, i) => !i || pool >= pools[i - 1]!)).toBe(true);
    }
  });

  it('keeps the lightning away while lamps in view strike, and no longer', () => {
    const { wave, frame, film } = setup();
    expect(wave.striking).toBe(false);
    frame(50, { day: lampDayOf(1, true) });
    expect(wave.striking).toBe(true);
    film(20_000);
    expect(wave.striking).toBe(false);
  });
});

it('follows the sun through a real dusk, street by street', () => {
  const lamps = town(40, 2);
  const { wave, frame, film } = setup(lamps);
  const share = (day: number) => {
    // The sun is looked at once a second.
    for (let from = 0.71, i = 0; from > day; from -= 0.001, i++) {
      frame(1000, { day: from });
    }
    film(10_000);
    return lightOf(wave, lamps).filter((light) => light === 1).length / lamps.length;
  };
  expect(share(1 - DUSK)).toBe(0);
  const half = share(1 - (DUSK + WAVE.dark) / 2);
  expect(half).toBeGreaterThan(0.25);
  expect(half).toBeLessThan(0.75);
  expect(share(1 - WAVE.dark - 0.001)).toBe(1);
});

describe('what is so at once', () => {
  const lit = (wave: LampWave, lamps: readonly VisibleLamp[]) =>
    lightOf(wave, lamps).every((light) => light === 1);
  it('a map that opens by night, one that stands still, and one that nobody watched', () => {
    const lamps = town();
    expect(lit(setup(lamps, { day: 0 }).wave, lamps)).toBe(true);
    const still = setup(lamps);
    still.frame(50, { day: 0, still: true });
    expect(lit(still.wave, lamps)).toBe(true);
    const away = setup(lamps);
    away.frame(WAVE.away + 100, { day: 0 });
    expect(lit(away.wave, lamps)).toBe(true);
  });
  it('another year, and a wave that motion is turned off in', () => {
    const lamps = town();
    const { wave, frame } = setup(lamps);
    frame(50, { told: 1950 });
    frame(500, { day: 0 });
    expect(lit(wave, lamps)).toBe(true);
    const cut = setup(lamps);
    cut.frame(50, { day: 0 });
    cut.frame(500);
    expect(lit(cut.wave, lamps)).toBe(false);
    cut.frame(50, { still: true });
    expect(lit(cut.wave, lamps)).toBe(true);
  });
  it('lamps that arrive with another tile, as far as the light has come by then', () => {
    const lamps = town(1, 5);
    const { wave, frame, film } = setup(lamps.slice(0, 4), { day: 0 });
    frame(50, { lamps });
    expect(lit(wave, lamps)).toBe(true);
    frame(50, { day: 1 });
    film(5000);
    expect(lightOf(wave, lamps).every((light) => light === 0)).toBe(true);
  });
});

it('gives the same lists again while nothing changes, and other ones with each step', () => {
  const lamps = town(),
    hardware = lamps.map(fixtureOf);
  const { wave, frame, film } = setup(lamps);
  const [version, dark, out] = [wave.version, wave.lit(lamps), wave.fixtures(hardware)];
  expect(dark).toHaveLength(0);
  expect(out.every((one) => one.kind === 'streetlight' && one.out)).toBe(true);
  frame(5000 / 50);
  frame();
  expect(wave.version).toBe(version);
  expect(wave.lit(lamps)).toBe(dark);
  expect(wave.fixtures(hardware)).toBe(out);
  frame(50, { day: 0 });
  let versions = wave.version;
  const steps = film(3000, 10).length;
  versions = wave.version - versions;
  expect(versions).toBeGreaterThan(5);
  expect(versions).toBeLessThanOrEqual((steps * 10) / WAVE.step + 1);
  film(26_000);
  expect(wave.fixtures(hardware)).toBe(hardware);
});

it('leaves other lights alone, and lamps that are broken or flicker as they are', () => {
  const lamps = [
    lamp(1, 0, 0, { state: LampState.flicker, seed: 29 }),
    lamp(1, 30, 0, { state: LampState.dead, seed: 30 }),
    lamp(1, 60, 0, { state: LampState.flood, street: undefined }),
  ];
  const { wave, frame, film } = setup(lamps);
  expect(wave.lit(lamps)).toEqual([lamps[2]]);
  frame(50, { day: 0 });
  film(30_000);
  expect(wave.lit(lamps)).toBe(lamps);
});

it('groups lamps without a street by where they are', () => {
  const lamps = [0, 1, 2, 300, 301].map((x) => lamp(0, x * 3, 0));
  const { wave, frame, film } = setup(lamps);
  frame(50, { day: 0 });
  film(30_000);
  expect(lightOf(wave, lamps)).toEqual([1, 1, 1, 1, 1]);
});

it('lets those near the middle be heard, at most two a second, and somebody look up now and then', () => {
  const lamps = town(8, 5);
  const someone = { kind: 'person', lng: lamps[17]!.lng, lat: lamps[17]!.lat };
  const people = lamps.map(({ lng, lat }) => ({ ...someone, lng, lat }));
  const { frame, cue, feel, scene } = setup(lamps, { people });
  expect(cue).not.toHaveBeenCalled();
  frame(50, { day: 0 });
  const heard: number[] = [];
  cue.mockImplementation(() => heard.push(at));
  let at = 0;
  for (; at < 20_000; at += 50) frame();
  expect(heard.length).toBeGreaterThan(2);
  heard.forEach(
    (time, i) => i && expect(time - heard[i - 1]!).toBeGreaterThanOrEqual(WAVE.heard.apart),
  );
  const { to } = localMetricProjection(MIDDLE);
  for (const [{ kind, lng, lat }] of cue.mock.calls) {
    expect(kind).toBe('lamp');
    expect(Math.hypot(...to([lng, lat]))).toBeLessThan(WAVE.heard.near);
  }
  expect(feel.mock.calls.length).toBeGreaterThan(0);
  expect(feel.mock.calls.length).toBeLessThanOrEqual(3);
  expect(feel.mock.calls[0]!.slice(1)).toEqual([['lit'], 12, 1]);
  // From further out nobody hears them, and nothing is heard of a map that opens by night.
  cue.mockClear();
  setup(lamps, { day: 0 });
  const far = setup(lamps, { zoom: 16 });
  far.frame(50, { day: 0 });
  far.film(20_000);
  expect(far.cue).not.toHaveBeenCalled();
  expect(scene.day).toBe(0);
});

it('has each lamp in view glint once as it lights up, and none of those that go off', () => {
  const lamps = [...town(5, 4), lamp(9, 900, 0)];
  const { frame, film, show } = setup(lamps);
  frame(50, { day: 0 });
  film(20_000);
  const places = show.mock.calls.map(([{ at }]) => at.join()).sort();
  expect(places).toEqual(lamps.slice(0, -1).map(({ pool }) => pool.join()).sort()); // prettier-ignore
  frame(50, { day: 1 });
  film(8000);
  expect(show).toHaveBeenCalledTimes(20);
  // Its ring only opens: no place is lit again once it was left, from afar or up close.
  const { draw, seconds } = glintOf(MIDDLE);
  for (const wide of [0.2, 0.36, 1.4]) {
    const lit = new Map<string, number>();
    for (let step = 0; step < 5; step++)
      draw!({
        age: (seconds * (step + 0.5)) / 5,
        wide,
        tall: 2 * wide,
        mark(_: string, across: number, down: number) {
          const place = `${across} ${down}`;
          expect([step, step - 1]).toContain(lit.get(place) ?? step);
          lit.set(place, step);
        },
      } as never);
    expect(lit.size).toBeGreaterThan(20);
  }
  expect(seconds).toBeLessThan(1);
});

it('finds where lamps stand along a street, whichever way it runs', () => {
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, -1],
    [-0.4, 1],
  ] as const) {
    const at = [0, 1, 2, 3].map((i) => from([i * 30 * dx, i * 30 * dy]));
    const { shares, length } = alongStreet(at, false);
    expect(length).toBeCloseTo(90 * Math.hypot(dx, dy), 0);
    const [first, second, third, last] = shares[0]! < 0.5 ? shares : [...shares].reverse();
    for (const [share, want] of [[first, 0], [second, 1 / 3], [third, 2 / 3], [last, 1]] as const) expect(share).toBeCloseTo(want, 3); // prettier-ignore
    expect(alongStreet(at, true).shares[0]).toBeCloseTo(1 - shares[0]!, 6);
  }
  expect(alongStreet([MIDDLE], false)).toEqual({ length: 0, shares: [0] });
});

it('tells how much light of a promenade is on the ground, but not of other rows', () => {
  const lamps = Array.from({ length: 6 }, (_, i) => lamp(0, (i - 3) * 45, 0));
  const styled = (style?: string) =>
    lamps.map((one) => ({ ...fixtureOf(one), ...(style && { style }) }) as StreetFixture);
  const [row, usual] = [styled('lantern'), styled()];
  const { wave, frame } = setup(lamps);
  let [rising, others] = [0, 0];
  frame(50, { day: 0 });
  for (let i = 0; i < 700; i++) {
    frame(50);
    for (const one of wave.fixtures(row)) rising += +('rising' in one);
    for (const one of wave.fixtures(usual)) others += +('rising' in one);
  }
  expect(rising).toBeGreaterThan(0);
  expect(others).toBe(0);
});

it('keeps a lone lamp’s own color, and tells how much of its light is on the ground', () => {
  const pale = 2 << 3;
  const lamps = Array.from({ length: 12 }, (_, i) =>
    lamp(0, (i - 6) * 45, 0, { street: undefined, seed: 1 | pale }),
  );
  const hardware = lamps.map((one) => ({ ...fixtureOf(one), style: 'bulb' }) as StreetFixture);
  const { wave, frame } = setup(lamps);
  const was = lamps.map(() => 0);
  let blinked = 0;
  frame(50, { day: 0 });
  for (let i = 0; i < 700; i++) {
    frame(50);
    for (const { seed } of wave.lit(lamps)) expect(seed & 7).toBe(1);
    wave.fixtures(hardware).forEach((one, k) => {
      if (one.kind !== 'streetlight') return;
      const pool = one === hardware[k] ? 1 : one.rising!.pool;
      expect(pool).toBeGreaterThanOrEqual(was[k]!);
      if (one.out && pool) blinked++;
      if (one.glow) expect(one.tint).toBeGreaterThan(0);
      was[k] = pool;
    });
  }
  expect(blinked).toBeGreaterThan(0);
  expect(was).toEqual(lamps.map(() => 1));
  expect(wave.lit(lamps).every(({ seed }) => seed >> 3 === 2)).toBe(true);
});

it('leaves no lamp to nobody where two streets meet and one of them goes', () => {
  const [corner, other] = [lamp(1, 0, 0), lamp(1, 30, 0)];
  const crossing = { ...corner, street: 2 };
  // The one that had the corner's lamp ends elsewhere in the next tile, or comes to it again.
  for (const [before, after] of [
    [
      [corner, other, crossing],
      [other, crossing],
    ],
    [
      [other, crossing],
      [corner, other, crossing],
    ],
  ] as const) {
    const { wave, frame } = setup([...before]);
    frame(50, { lamps: after });
    frame(50, { day: 0, still: true });
    expect(lightOf(wave, after)).toEqual(after.map(() => 1));
    frame(50, { day: 1 });
    expect(lightOf(wave, after)).toEqual(after.map(() => 0));
  }
});
