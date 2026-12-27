import type { CarnivalRide, RuntimeSeasonShow } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { fiesta } from './fiesta';
import { drawn, eventOf, frameOf, place, seasonOf, viewOf } from './stage.test-utils';

/** 13 September 2027, six days before the feast that the window goes by. */
const DAY = Math.floor(Date.UTC(2027, 8, 13) / 86_400_000);
const anchor = { month: 9, weekday: 0, nth: 3, offset_days: 0 };
const window = { anchor, days_before: 9, days_after: 0 };
const show = (kind: RuntimeSeasonShow['kind'], from: number, over: object = {}) => ({
  ...{ id: kind, kind, label: kind, hours: [from * 60, (from + 4) * 60] },
  ...{ path: [place(30, 50), place(70, 50), place(30, 50)], count: 20, ...over },
});
const grounds = [[place(25, 55), place(75, 55), place(75, 85), place(25, 85), place(25, 55)]];
const shows = [
  show('band', 7),
  show('dance', 14, { path: [place(30, 50), place(70, 50)] }),
  show('concert', 19, { path: [place(50, 45), place(50, 85)], grounds, count: 120 }),
  show('vigil', 3, { days: [-1] }),
];
const season = seasonOf('feast', { window, shows });
const at = (hour: number, over: object = {}) =>
  frameOf({ season, date: DAY, minutes: hour * 60, night: hour > 18 || hour < 5 ? 1 : 0, ...over });
const seen = (hour: number, over?: object) => fiesta().seen!(at(hour, over));

it('puts on each show at its hours and on its days, and makes way for an event', () => {
  expect([8, 12, 15, 20, 4].map((hour) => seen(hour))).toEqual([
    ...[['corps'], [], ['dancers'], ['concert'], []],
  ]);
  expect(seen(4, { date: DAY + 5 })).toEqual(['vigil']);
  expect(seen(15, { event: eventOf('parade') })).toEqual([]);
});

it('shows the best of itself at any hour to whoever only looks at the season', () => {
  const preview = { preview: true, date: DAY + 100 };
  expect([9, 13, 23].map((hour) => seen(hour, preview))).toEqual([
    ...[['corps'], ['dancers'], ['concert']],
  ]);
  // A novena of evenings is there too, whatever its days; what is before dawn isn't.
  const novena = seasonOf('feast', {
    window,
    shows: [...shows, { ...show('vigil', 18, { days: [-2] }), id: 'novena' }],
  });
  expect(seen(23, { ...preview, season: novena })).toContain('vigil');
});

it('answers a click on a show with much more to see, and lets it be heard', () => {
  for (const [hour, kind] of [
    [8, 'corps'],
    [15, 'dancers'],
    [20, 'concert'],
  ] as const) {
    const part = fiesta();
    const bits = (time: number) => drawn(part, at(hour, { time })).count("*'`,");
    const before = bits(2);
    expect(before).toBeLessThan(100);
    const [sound] = part.sounds!(at(hour, { time: 2 }));
    expect(sound).toMatchObject({ of: kind });
    const click = { at: [sound!.lng, sound!.lat] as const };
    expect(part.tap!({ at: place(5, 5) }, at(hour, { time: 2 }))).toBeUndefined();
    expect(part.tap!(click, at(hour, { time: 2 }))).toBe(kind);
    expect(bits(3)).toBeGreaterThan(before + 15);
    // Words at once, then how somebody else feels; both are gone before long.
    const said = (time: number) => part.bubbles!(at(hour, { time }));
    expect(said(2.1)).toMatchObject([{ topic: 'fiesta' }]);
    expect(said(3)).toMatchObject([{ topic: 'fiesta' }, {}]);
    expect(said(3)[1]).toHaveProperty('mood');
    expect(said(3)[0]!.id).toBe(said(2.1)[0]!.id);
    const alone = Array.from({ length: 110 }, (_, i) => said(20 + i / 5).length);
    expect(Math.max(...alone)).toBe(1);
    expect(alone.filter(Boolean).length).toBeLessThan(55);
  }
});

const ride = (style: string, east: number, south: number, size: number, of = {}) =>
  ({
    ...{ id: style, style, at: place(east, south), size_m: [size, size], angle_deg: 0 },
    ...of,
  }) as unknown as CarnivalRide;
const lot = ride('midway', 50, 50, 90);
const perya = [
  ...[lot, ride('booth', 50, 80, 4)],
  ...[ride('ferris-wheel', 25, 30, 18), ride('carousel', 75, 30, 14)],
].map((part) => ({
  ...{ kind: 'season-installation', id: part.id },
  record: { ...part, kind: 'carnival', installation: 'perya' },
})) as unknown as StreetFixture[];
const rides = [ride('octopus', 75, 60, 14)];
const carnival = (over: object = {}) =>
  frameOf({
    ...{ fixtures: perya, season: seasonOf('perya', { installations: [{ id: 'perya', rides }] }) },
    ...over,
  });

it('races a ride on that is clicked, and lets the balloons of a booth go', () => {
  const part = fiesta();
  const ink = (time: number) => drawn(part, carnival({ time })).stage.marks.join();
  expect(part.sounds!(carnival()).map(({ of }) => of)).toEqual(['perya', 'squeal', 'ding']);
  const [still, turned] = [ink(4), ink(5)];
  expect(turned).not.toBe(still);
  // The one that only the pack names answers as well.
  for (const [east, south, of] of [
    [75, 60, 'ride'],
    [25, 30, 'ride'],
    [50, 80, 'booth'],
  ] as const)
    // prettier-ignore
    expect(part.tap!({ at: place(east, south) }, carnival({ time: 4 }))).toBe(of);
  expect(part.tap!({ at: place(50, 50) }, carnival({ time: 4 }))).toBeUndefined();
  expect(ink(5)).not.toBe(turned);
  expect(part.bubbles!(carnival({ time: 5 }))).toMatchObject([{ mood: 'gift' }, { mood: 'happy' }]);
  part.clear!();
  // With a squeal, somebody on that ride cries out.
  const [, squeal] = part.sounds!(carnival({ time: 1 }));
  expect(part.bubbles!(carnival({ time: 1 }))).toMatchObject([
    { at: [squeal!.lng, squeal!.lat], topic: 'carnival' },
  ]);
  expect(part.bubbles!(carnival({ time: 6 }))).toEqual([]);
  expect(ink(5)).toBe(turned);
});

it('stands still and empty when it is shut, and still answers a click', () => {
  const shut = { installations: [{ id: 'perya', rides, hours: [840, 0] }] };
  const at = (minutes: number, time: number) =>
    carnival({ minutes, time, season: seasonOf('perya', shut) });
  const part = fiesta();
  const ink = (frame: ReturnType<typeof at>) => drawn(part, frame).stage.marks.join();
  // Past midnight no ride turns; the lamps round them still run.
  const alone = (minutes: number, time: number) =>
    ink({ ...at(minutes, time), fixtures: perya.slice(2) });
  const still = alone(180, 4);
  expect(alone(180, 5) === still).toBe(true);
  // Nor does anybody sit in one.
  const [shutRides, openRides] = [180, 1200].map((minutes) => {
    const frame = { ...at(minutes, 4), fixtures: perya.slice(2) };
    return drawn(fiesta(), frame).stage.marks.join();
  });
  expect(openRides === shutRides).toBe(false);
  expect(part.sounds!(at(180, 1))).toEqual([]);
  expect(part.bubbles!(at(180, 1))).toEqual([]);
  expect(part.tap!({ at: place(75, 60) }, at(180, 5))).toBe('ride');
  expect(alone(180, 6) === still).toBe(false);
  part.clear!();
  // It opens again, full of people.
  expect(part.sounds!(at(1200, 1))).toHaveLength(3);
  const crowds = [180, 1200].map((minutes) => {
    const { marks } = drawn(part, at(minutes, 5)).stage;
    return marks.filter(Boolean).length;
  });
  expect(crowds[1]).toBeGreaterThan(crowds[0]!);
});

const flags = Array.from({ length: 20 }, (_, k) => ({
  ...{ kind: 'season-bunting', id: `street/${k}`, style: 'red-yellow-rectangles', seed: 0 },
  ...{ from: place(5 + k * 5, 46), to: place(5 + k * 5, 54) },
})) as unknown as StreetFixture[];
const hung = (over: object = {}) =>
  frameOf({ season: seasonOf('feast', { bunting: { corridors: [] } }), fixtures: flags, ...over });

it('hangs rows of flags and an arch of lamps over a street, and a gust goes through all of them', () => {
  const part = fiesta();
  const rows = (time: number) => drawn(part, hung({ time }), viewOf(100, 100, 1, 1));
  expect(rows(0).count('vV<>^')).toBeGreaterThan(80);
  expect(rows(0).count('*')).toBeGreaterThan(8);
  expect(part.seen!(hung())).toEqual(['light-arches']);
  expect(part.tap!({ at: place(50, 20) }, hung())).toBeUndefined();
  expect(part.tap!({ at: place(50, 50), ground: 'building' }, hung())).toBeUndefined();
  expect(part.tap!({ at: place(50, 50), lamp: true }, hung())).toBeUndefined();
  expect(part.tap!({ at: place(50, 50) }, hung())).toBe('flags');
  expect(part.bubbles!(hung())).toMatchObject([{ at: place(50, 50), topic: 'fiesta' }]);
  // The scraps it shakes out are there at once here, and further on only later.
  const far = (time: number) => rows(time).lines.map((line) => line.slice(0, 12)).join('').replace(/[ \-.|]/g, ''); // prettier-ignore
  expect(far(2.5).length).toBeGreaterThan(far(0.5).length);
});

/** In a shower that has gone on for a while, and in a storm. */
const rain = { rain: 0.8, wet: 1, storm: false, cover: 1, gale: 0 };
const storm = { rain: 1, wet: 1, storm: true, cover: 1, gale: 1 };

it('goes on with a show under umbrellas, and stops it under canvas for a storm', () => {
  for (const [hour, kind] of [
    [8, 'corps'],
    [15, 'dancers'],
    [20, 'concert'],
  ] as const) {
    const part = fiesta();
    const now = (time: number, weather = rain) => at(hour, { time, weather });
    drawn(part, now(2));
    expect(part.seen!(now(2))).toEqual(expect.arrayContaining([kind, 'umbrellas']));
    const [wet] = part.sounds!(now(2));
    expect(wet).toMatchObject({ of: kind });
    expect(wet!.level).toBeLessThan(1);
    drawn(part, now(3, storm));
    expect(part.seen!(now(3, storm))).toEqual(expect.arrayContaining([kind, 'tents']));
    expect(part.sounds!(now(3, storm))).toEqual([]);
    // Its canvas sheds the water, and they speak of the storm.
    const click = { at: [wet!.lng, wet!.lat] as const };
    expect(part.tap!(click, now(3, storm))).toBe('canvas');
    expect(part.bubbles!(now(3.1, storm))).toMatchObject([{ topic: 'gale' }]);
  }
});

it('goes on with a procession of candles in any weather', () => {
  const vigil = seasonOf('feast', { window, shows: [show('vigil', 18, { count: 60 })] });
  const part = fiesta();
  const now = (weather = storm) => at(19, { season: vigil, weather });
  drawn(part, now());
  expect(part.seen!(now())).toEqual(['vigil', 'umbrellas']);
  expect(part.sounds!(now())).toMatchObject([{ of: 'vigil' }]);
});

it('stops the rides in a storm, which only rock for a click, and starts them again after it', () => {
  const part = fiesta();
  const now = (time: number, weather: typeof rain | undefined = undefined) =>
    carnival({ time, night: 1, ...(weather && { weather }) });
  const picture = (...from: Parameters<typeof now>) => {
    // The wheel alone, north-west of all that a storm still moves.
    const { stage, cols } = { ...drawn(part, now(...from)), cols: 100 };
    const out: number[] = [];
    for (let row = 9; row < 21; row++) for (let i = (row * cols + 24) * 4; i < (row * cols + 27) * 4; i++) out.push(stage.marks[i]!); // prettier-ignore
    return out.join();
  };
  expect(picture(4)).not.toBe(picture(5));
  const still = picture(6, storm);
  expect(picture(9, storm)).toBe(still);
  expect(part.sounds!(now(9, storm)).map(({ of }) => of)).toEqual(['perya']);
  expect(part.seen!(now(9, storm))).toContain('tents');
  expect(part.tap!({ at: place(25, 30) }, now(9, storm))).toBe('ride-rocks');
  expect(part.tap!({ at: place(50, 80) }, now(9, storm))).toBe('canvas');
  expect(part.bubbles!(now(9.5, storm))).toHaveLength(1);
  picture(20);
  expect(picture(21)).not.toBe(picture(23));
});

it('has the flags whip in a storm, some of them torn loose, and hang limp in the rain', () => {
  const view = viewOf(100, 100, 1, 1);
  const wind = (strength: number) => ({ from: 45, dir: [-0.7, 0.7] as [number, number], strength });
  const rows = (over: object) => drawn(fiesta(), hung({ time: 3, ...over }), view);
  const up = (over: object) => rows(over).count('V<>^/');
  expect(up({ weather: rain, wind: wind(0.7) })).toBeLessThan(up({ wind: wind(0.7) }));
  const whipped = { weather: storm, wind: wind(1.5) };
  // Beyond the street, where none hangs in the dry.
  const far = (over: object) => rows(over).lines.filter((_, row) => row < 42 || row > 58).join('').trim().length; // prettier-ignore
  expect(far({})).toBe(0);
  expect(far(whipped)).toBeGreaterThan(3);
  expect(fiesta().sounds!(hung(whipped))).toEqual([]);
});
