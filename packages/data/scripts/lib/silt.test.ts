import { isSilt, mixedPart, siltLine, type LngLat } from '@atlas/shared';
import type { Feature, Geometry } from 'geojson';
import { expect, it } from 'vitest';
import { localFrame } from './geo';
import { siltOf } from './silt';

const CENTER: LngLat = [123.2, 13.6];
const { toLngLat } = localFrame(CENTER);
type Point = [number, number];
/** A waterway through these places, m east and north of the center. */
const way = (kind: 'river' | 'stream', ...points: Point[]): Feature<Geometry> => ({
  type: 'Feature',
  properties: { waterway: kind },
  geometry: { type: 'LineString', coordinates: points.map((p) => [...toLngLat(p)]) },
});
/** Water with banks so far to either side of a straight west to east line. */
const water = (from: number, to: number, half: number): Feature<Geometry> => ({
  type: 'Feature',
  properties: { natural: 'water' },
  geometry: {
    type: 'Polygon',
    coordinates: [
      (
        [
          [from, -half],
          [to, -half],
          [to, half],
          [from, half],
          [from, -half],
        ] as Point[]
      ).map((p) => [...toLngLat(p)]),
    ],
  },
});
/** The mountain is all that lies north of 1,000 m; nothing else there brings any mud. */
const rises = (at: LngLat) => (localFrame(CENTER).toMeters(at)[1] >= 1000 ? 0 : undefined);
/** A river from west to east that a creek runs into from the north at 0, 0. */
const main = [way('river', [-1000, 0], [0, 0]), way('river', [0, 0], [2000, 0])];
const creek = way('stream', [0, 1500], [0, 500], [0, 0]);
const meters = (at: LngLat) => localFrame(CENTER).toMeters(at);

it('follows the mud down a creek and into a clear river, from the bank it comes in at', () => {
  const silt = siltOf([...main, creek, water(-1100, 2100, 20)], CENTER, rises);
  expect(isSilt(silt)).toBe(true);
  const [above, below, down] = silt.reaches;
  // Of the clear river only its end, to keep the mud off that.
  expect(above).not.toHaveProperty('own');
  expect(above).not.toHaveProperty('joins');
  expect(meters(siltLine(above!)[0]!)[0]).toBeGreaterThan(-201);
  // It flows east, so what comes from the north comes over its left bank.
  expect(below!.joins).toMatchObject({ bank: -1, share: 0.3, since: 0, part: 1 });
  expect(below!.joins!.from).toBeCloseTo(1000, -2);
  expect(below).not.toHaveProperty('own');
  expect(below!.ends).toBe(true);
  expect(below!.half.every((half) => Math.abs(half - 200) < 10)).toBe(true);
  // The creek has 500 m of the mountain before it, and ends at the river's bank.
  expect(down!.own).toEqual({ from: -500, part: 1 });
  const mouth = meters(siltLine(down!).at(-1)!)[1];
  expect(mouth).toBeGreaterThanOrEqual(19);
  expect(mouth).toBeLessThan(40);
});

it('tells the right bank from the left', () => {
  const south = way('stream', [0, 1500], [-300, 600], [-300, -300], [0, 0]);
  const { reaches } = siltOf([...main, south, water(-1100, 2100, 20)], CENTER, rises);
  expect(reaches.find(({ joins }) => joins)!.joins!.bank).toBe(1);
});

it('puts a line that is off into the middle of its water', () => {
  const off = [way('river', [-500, 12], [500, 12])];
  const { reaches } = siltOf([...off, water(-600, 600, 20)], CENTER, () => 0);
  const [, second] = siltLine(reaches[0]!);
  expect(Math.abs(meters(second!)[1])).toBeLessThan(2);
  // Where there is nothing but a line it is as wide as such a river mostly is.
  expect(siltOf(off, CENTER, () => 0).reaches[0]!.half[0]).toBe(40);
});

it('thins the mud once another river has mixed with it, and shares it where a river parts', () => {
  const second = way('stream', [1000, 1500], [1000, 0]);
  const silt = siltOf(
    [
      way('river', [-1000, 0], [0, 0]),
      way('river', [0, 0], [1000, 0]),
      way('river', [1000, 0], [2000, 0]),
      way('stream', [1000, 0], [1000, -800]),
      creek,
      second,
      water(-1100, 2100, 20),
    ],
    CENTER,
    rises,
  );
  const further = silt.reaches.find(({ own, joins }) => own && joins)!;
  expect(further.own!.part).toBeCloseTo(mixedPart(0.3));
  expect(further.own!.from).toBeCloseTo(2000, -2);
  // The ditch that leaves there carries what the river did.
  const ditch = silt.reaches.find((reach) => meters(siltLine(reach).at(-1)!)[1] < -700)!;
  expect(ditch.own!.part).toBeCloseTo(mixedPart(0.3));
});

it('leaves out what never meets any of it', () => {
  expect(siltOf([way('stream', [500, 0], [900, 0])], CENTER, rises).reaches).toEqual([]);
});
