import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { EXTENT, metersPerUnit } from '../raster/tile-space';
import { areaAround } from './area';
import { blockAt } from './block';
import {
  allLitAfter,
  cellAt,
  darkNow,
  litAfter,
  outNow,
  settledAfter,
  type Outage,
} from './outage';
import { SEQUENCE, sequenceOf, type BuiltTile } from './sequence';
import { gridOf, place, type Meters } from './testing/streets';

const { tile, life } = gridOf(LifeLine.roadMinor, 120, 80);
const per = metersPerUnit(tile);
const spot = ([x, y]: Meters) => ({ x: EXTENT / 2 + x / per, y: EXTENT / 2 + y / per });
/** The middles of two rows of houses, back to back, 8 m wide and 9 m deep. */
const homes = [-25, -51].flatMap((y) =>
  Array.from({ length: 9 }, (_, i): Meters => [i * 11 - 44, y]),
);
const town = (middles: readonly Meters[]): (typeof life & BuiltTile['life'])[] => [
  {
    ...life,
    areas: middles.map(([x, y]) => ({
      kind: 'blocked' as const,
      rings: [([[-4, -4.5], [4, -4.5], [4, 4.5], [-4, 4.5]] as const).map(([dx, dy]) => spot([x + dx, y + dy]))], // prettier-ignore
    })),
  },
];
const BACK = 20_000;
const outage = (middles: readonly Meters[]) => {
  const tiles = town(middles).map((of) => ({ tile, life: of }));
  const block = blockAt(place([-44, -25]), tiles);
  const sequence = sequenceOf(block, tiles);
  return { id: 1, lamp: place([-44, -25]), block, since: 0, back: BACK, sequence: () => sequence } satisfies Outage; // prettier-ignore
};
const cell = ({ block }: Outage, at: Meters) => cellAt(block, place(at));
/** When what is dark at first gets light, ms after the power is back. */
const rises = (dark: (now: number) => boolean, until = 9000) => {
  const at: number[] = [];
  for (let ms = -20, was = true; ms < until; ms += 20) {
    const now = dark(BACK + ms);
    if (was && !now) at.push(ms);
    was = now;
  }
  return at;
};

it('lights one house after another, the nearest first, each with a flicker or two', () => {
  const back = outage(homes);
  const times = homes.map((home) => rises((now) => darkNow(back, cell(back, home), now)));
  const [firsts, lasts] = [times.map((at) => at[0]!), times.map((at) => at.at(-1)!)];
  expect(new Set(firsts).size).toBe(homes.length);
  expect(firsts[0]).toBe(0);
  expect(firsts.slice(0, 9)).toEqual([...firsts.slice(0, 9)].sort((a, b) => a - b));
  expect(new Set(times.map((at) => at.length))).toEqual(new Set([2, 3]));
  // All of a house at once, and its yard with it.
  for (const by of [
    [3, 3],
    [-3, 4],
    [0, 6],
  ] as const)
    // prettier-ignore
    homes.forEach(([x, y], i) =>
      expect(rises((now) => darkNow(back, cell(back, [x + by[0], y + by[1]]), now))).toEqual(times[i]), // prettier-ignore
    );
  expect(Math.max(...lasts)).toBeLessThan(allLitAfter(back));
  expect(allLitAfter(back)).toBeLessThan(6000);
});

it('has a street’s lamps on for good once the houses round them are, and no place brighter more than twice a second', () => {
  const back = outage(homes);
  const lamps: Meters[] = [-50, -30, -10, 10, 30, 50].map((x) => [x, 0]);
  const comes = lamps.map((at) => rises((now) => outNow(back, cell(back, at), now)));
  for (const at of comes) expect(at.length).toBe(1);
  // They follow the houses along the street.
  expect(comes[5]![0]!).toBeGreaterThan(comes[0]![0]!);
  for (const [x, y] of [...homes, ...lamps]) {
    // Its own light, and every lamp's near enough to reach it.
    const near = lamps.filter(([to, on]) => Math.hypot(to - x, on - y) < 16);
    const at = [
      ...rises((now) => darkNow(back, cell(back, [x, y]), now)),
      ...near.map((lamp) => comes[lamps.indexOf(lamp)]![0]!),
    ].sort((a, b) => a - b);
    const apart = at.filter((time, i) => time !== at[i - 1]);
    apart.forEach((time, i) => expect((apart[i + 2] ?? Infinity) - time).toBeGreaterThan(1000));
    // Whoever cheers there does so only then (storm/cheers.ts).
    expect(settledAfter(back, cell(back, [x, y]))).toBeGreaterThanOrEqual(at.at(-1)! - 20);
  }
});

it('takes no longer where the houses are many, and goes by the distance where there are none', () => {
  const many = Array.from({ length: 200 }, (_, i): Meters => [(i % 20) * 5 - 48, -12 - 6 * Math.floor(i / 20)]); // prettier-ignore
  expect(allLitAfter(outage(many))).toBeLessThan(7500);
  const back = outage([]);
  const [near, far] = [[-44, -25], [50, -60]].map((at) => litAfter(back, cell(back, at as [number, number]))); // prettier-ignore
  expect(near).toBeLessThan(far!);
  expect(rises((now) => darkNow(back, cell(back, [50, -60]), now)).length).toBe(1);
});

it('goes from house to house over a whole neighborhood too, one block after another', () => {
  const street = Array.from({ length: 320 }, (_, i): Meters => [(i % 40) * 11 - 220, Math.floor(i / 40) * 80 - 305]); // prettier-ignore
  const tiles = town(street.flatMap(([x, y]): Meters[] => [[x, y], [x, y + 26]])).map((of) => ({ tile, life: of })); // prettier-ignore
  const block = areaAround({ at: place([0, 0]), center: place([0, 4]) }, tiles);
  const sequence = sequenceOf(block, tiles);
  const back: Outage = { id: 1, lamp: place([0, 0]), block, since: 0, back: BACK, sequence: () => sequence }; // prettier-ignore
  const inside = street.filter((home) => cell(back, home) >= 0);
  expect(inside.length).toBeGreaterThan(80);
  const all = inside.map((home) => {
    const at = cell(back, home);
    const own = rises((now) => darkNow(back, at, now), 14_000);
    expect(own.length).toBeGreaterThan(1);
    // The house, its lamps, and the cheers over it after those.
    const times = [...own, litAfter(back, at)];
    times.forEach((time, i) => expect((times[i + 2] ?? Infinity) - time).toBeGreaterThan(1000));
    return { first: own[0]!, order: block.order[at]! };
  });
  // The crew's own light has only just gone out.
  expect(Math.min(...all.map(({ first }) => first))).toBeGreaterThanOrEqual(SEQUENCE.rests);
  expect(new Set(all.map(({ first }) => first)).size).toBeGreaterThan(60);
  for (const { first, order } of all)
    for (const other of all) if (other.order > order) expect(other.first).toBeGreaterThanOrEqual(first); // prettier-ignore
  expect(allLitAfter(back)).toBeLessThan(12_000);
});
