import type { Quarters } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import type { Noise } from '../life/noise';
import { HERE, metersTo, placeAt, sceneOn } from './frog-testing';
import { played, type Frame } from './orchard-testing';
import type { WildScene } from './scene';
import { coming, seated, TOWN_SWALLOWS, TownSwallows } from './town-swallows';
import { seatsOn, TOWNS, townsOf } from './towns';

/** A grid of 40 m cells round `HERE`, with a center so many cells wide in it, and a village far off. */
const quarters = (() => {
  const [size, half] = [81, 40.5 * 40];
  const [west, north] = placeAt(-half, -half),
    [east, south] = placeAt(half, half);
  const rows = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      Math.hypot(x - 40, y - 40) < 8 || (x < 3 && y < 3) ? 'c' : 't',
    ).join(''),
  );
  return { bounds: [west, south, east, north], rows } satisfies Quarters;
})();
const [TOWN] = townsOf(quarters) as [ReturnType<typeof townsOf>[number]];

/** Wires along streets 20 m apart, from the west to the east. */
const pole = (road: string, x: number, y: number) =>
  ({ id: `${road}${x}`, road, at: placeAt(x, y) }) as never;
const wires = Array.from({ length: 28 }, (_, i): StreetFixture => {
  const [road, x] = [`r${i % 7}`, 35 * (Math.floor(i / 7) - 2)];
  const y = 20 * ((i % 7) - 3);
  return {
    kind: 'utility-span',
    span: { id: `${i}`, kind: 'corridor', from: pole(road, x, y), to: pole(road, x + 35, y), seed: 7 * i + 1 }, // prettier-ignore
  };
});
const DUSK = 18 * 60;
const START = 1_790_000_000;
const scene = (more: Partial<WildScene> = {}): WildScene => ({
  ...sceneOn(() => 'grass', { size: [150, 130], wide: 0.9 }),
  ...{ quarters, swallows: 1, crowd: 1, rain: 0, wet: 0, fixtures: wires },
  ...{ sunAltitude: -4, minutes: DUSK, ...more },
});
/** Both clocks go on. */
const play = (them: TownSwallows, over: Partial<WildScene>, seconds: number, from = 0) => {
  const frames: Frame[] = [];
  const cues: ReturnType<typeof played>['cues'] = [];
  for (let at = from; at < from + seconds; at += 0.25) {
    const step = played(them, scene({ ...over, time: START + at }), 0.05, at);
    frames.push(...step.frames);
    cues.push(...step.cues);
  }
  return { frames, cues, last: frames.at(-1)! };
};
const flying = ({ marks }: Frame) => marks.filter(({ layer }) => layer === 'over');
const sitting = ({ marks }: Frame) => marks.filter(({ layer }) => layer !== 'over');

it('finds the middle of the town, and wires along some of its streets', () => {
  expect(townsOf(quarters)).toHaveLength(1);
  expect(Math.hypot(...metersTo(TOWN.at))).toBeLessThan(60);
  expect(townsOf({ ...quarters, rows: quarters.rows.map((row) => row.replace(/c/g, 't')) })).toEqual([]); // prettier-ignore
  const seats = seatsOn(wires, TOWN);
  const streets = new Set(seats.map(({ y }) => Math.round(y)));
  expect(streets.size).toBeGreaterThan(1);
  expect(streets.size).toBeLessThan(7);
  // Sorted by who sits down first, and a row's birds face across their wire.
  expect(seats.every(({ rank }, i) => !i || rank >= seats[i - 1]!.rank)).toBe(true);
  expect(seats.every(({ east, south }) => Math.abs(east) < 0.01 && Math.abs(south) > 0.99)).toBe(true); // prettier-ignore
  expect(seatsOn(wires, { ...TOWN, at: placeAt(TOWNS.reach + 400, 0) })).toEqual([]);
});

it('comes with the sun low in the evening, and sits until it rises', () => {
  expect(coming(12)).toBe(0);
  expect(coming(0)).toBe(1);
  expect(coming(-12)).toBe(0);
  expect(seated(-3, DUSK)).toBeLessThan(seated(-6, DUSK));
  expect(seated(-40, 23 * 60)).toBe(1);
  expect(seated(-40, 2 * 60)).toBe(1);
  expect(seated(10, 7 * 60)).toBe(0);
});

it('swirls over the town and sits down in rows, each bird a little on from frame to frame', () => {
  const them = new TownSwallows();
  const { frames, cues } = play(them, {}, 6);
  const [first, next] = [flying(frames[4]!), flying(frames[5]!)];
  expect(first.length).toBeGreaterThan(40);
  expect(first.length).toBeLessThan(330);
  const far = first.map((one) =>
    Math.min(...next.map(({ x, y }) => Math.hypot(one.x - x, one.y - y))),
  );
  // A quarter of a second at their pace.
  far.sort((a, b) => a - b);
  expect(far[Math.floor(0.95 * far.length)]).toBeLessThan(0.25 * TOWN_SWALLOWS.speed * 1.4);
  expect(sitting(frames[5]!).length).toBeGreaterThan(20);
  expect(sitting(frames[5]!).length).toBeLessThanOrEqual(TOWN_SWALLOWS.most);
  expect(cues.some(({ kind }) => kind === 'wires')).toBe(true);
  expect(them.swarms[0]!.birds).toBeGreaterThan(40);
  // Everybody sees the same ones.
  const other = play(new TownSwallows(), {}, 0.2, 5).last;
  expect(flying(other).length).toBeGreaterThan(40);
  expect(flying(other)[0]).toEqual(flying(frames[20]!)[0]);
});

it('goes up where the visitor clicks and where it bangs, and comes back to its wire', () => {
  const night = { sunAltitude: -30, minutes: 23 * 60 };
  const them = new TownSwallows();
  const { last } = play(them, night, 1);
  expect(flying(last)).toEqual([]);
  const { x, y } = sitting(last)[0]!;
  them.poke(placeAt(x, y));
  const { frames, cues } = play(them, night, 12, 1);
  expect(cues.filter(({ kind }) => kind === 'flush')).toMatchObject([{ asked: true }]);
  expect(Math.max(...frames.map((one) => flying(one).length))).toBeGreaterThan(4);
  expect(sitting(frames.at(-1)!).length).toBe(sitting(last).length);
  const horn: Noise = { kind: 'horn', lng: HERE[0], lat: HERE[1], reach: 130, loud: 1, passed: 0 };
  them.update(scene({ ...night, time: START + 13, clock: 13, noises: [horn] }));
  const after = play(them, night, 3, 13.25).frames;
  expect(Math.max(...after.map((one) => flying(one).length))).toBeGreaterThan(20);
});

it('leaves all together before sunrise, and is gone then', () => {
  const them = new TownSwallows();
  const dawn = { sunAltitude: -2, minutes: 5.5 * 60 };
  const { frames } = play(them, dawn, 45);
  const sat = sitting(frames[4]!).length;
  expect(sat).toBeGreaterThan(20);
  expect(flying(frames[4]!)).toEqual([]);
  expect(Math.max(...frames.map((one) => flying(one).length))).toBe(sat);
  expect(frames.at(-1)!.touches).toBeUndefined();
});

it('has none without a town, out of season, from too far or in a past hour of the day', () => {
  for (const over of [
    { quarters: undefined },
    { swallows: 0 },
    { wide: TOWN_SWALLOWS.far + 1 },
    { sunAltitude: 50, minutes: 12 * 60 },
  ])
    expect(play(new TownSwallows(), over, 1).last.touches).toBeUndefined();
});
