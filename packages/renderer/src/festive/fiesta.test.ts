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
