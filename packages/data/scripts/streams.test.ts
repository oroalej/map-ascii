import { streamLine, type BBox, type LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { Heights } from './lib/runoff-heights';
import { streamsOf } from './lib/streams';

/** A slope of 60 by 40 cells of 30 m that falls to the south, into a ravine down its middle. */
const [across, down] = [60, 40];
const perLat = 30 / 111_320,
  perLng = perLat / Math.cos((13.6 * Math.PI) / 180);
const [west, north] = [123, 13.6];
const heights: Heights = {
  values: Float64Array.from({ length: across * down }, (_, i) => {
    const [col, row] = [i % across, Math.floor(i / across)];
    return 1000 - 12 * row + 8 * Math.abs(col - 30);
  }),
  ...{ across, down, west, north, step: [perLng, perLat] },
};
const bounds: BBox = [west, north - down * perLat, west + across * perLng, north];
const place = (col: number, row: number): LngLat => [west + col * perLng, north - row * perLat];
const linesOf = (least: number, mapped: LngLat[][] = []) =>
  streamsOf(heights, bounds, least, mapped).map((stream) => streamLine({ bounds }, stream));

it('runs down the ravine from where enough drains into it', () => {
  const [line, ...others] = linesOf(0);
  expect(others).toEqual([]);
  const [from, to] = [line![0]!, line!.at(-1)!];
  // Not from the top, where next to nothing comes together.
  expect(from[1]).toBeLessThan(place(30, 3)[1]);
  expect(to[1]).toBeLessThan(place(30, 36)[1]);
  for (const [lng] of line!) expect(Math.abs(lng - place(30, 0)[0])).toBeLessThan(1.5 * perLng);
});

it('ends at the foot of the mountain, and where a map has the rest of it', () => {
  const foot = 1000 - 12 * 30;
  const [ended] = linesOf(foot);
  expect(ended!.at(-1)![1]).toBeGreaterThan(place(30, 33)[1]);
  const [short, ...others] = linesOf(0, [[place(30, 25), place(30, 39)]]);
  expect(others).toEqual([]);
  expect(short!.at(-1)![1]).toBeGreaterThan(place(30, 25)[1]);
  // One that is mapped all along has none of the model's beside it.
  expect(linesOf(0, [[place(30, 0), place(30, 39)]])).toEqual([]);
});
