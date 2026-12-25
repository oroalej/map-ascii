import { expect, it } from 'vitest';
import { LAMP_STRIDE, LampState } from '../life/lights';
import { LONE, placeLoneLamps, type LoneLampInput } from './lone-lamps';
import { EXTENT as TILE, lngLatToTile, MERCATOR_METERS, metersPerUnit } from './tile-space';

const EXTENT = 4096;
/** A unit is a quarter of a meter: the tile is about 1 km wide. */
const UNIT = 0.25;
const none: LoneLampInput = { lanes: [], cottages: [], fields: [], lit: [] };
const lane = (id: number, y = 2000, over: object = {}) => ({
  points: [
    { x: 0, y },
    { x: EXTENT, y },
  ],
  width: 6,
  id,
  ...over,
});
const lampsOf = (input: Partial<LoneLampInput>, origin = { x: 0, y: 0 }) => {
  const flat = placeLoneLamps({ ...none, ...input }, UNIT, UNIT, EXTENT, origin);
  return Array.from({ length: flat.length / LAMP_STRIDE }, (_, i) =>
    flat.slice(i * LAMP_STRIDE, (i + 1) * LAMP_STRIDE),
  );
};
const lanes = Array.from({ length: 40 }, (_, i) => lane(i + 1, 40 + i * 100));

it('has one here and there beside a lane, on no lattice that lanes share, and fewer by a track', () => {
  const all = lampsOf({ lanes });
  const places = (EXTENT * UNIT * lanes.length) / LONE.apart;
  // Those close to another's are left out.
  expect(all.length).toBeGreaterThan(places * LONE.lane * 0.5);
  expect(all.length).toBeLessThan(places * LONE.lane * 1.2);
  for (const [x, y, state, seed, tipX, tipY] of all) {
    expect(state).toBe(LampState.working);
    expect(seed! >> 3).toBeLessThan(3);
    const center = 40 + 100 * Math.round((y! - 40) / 100);
    expect(Math.abs(y! - center) * UNIT).toBeCloseTo(3.4);
    // Its light is out over the lane.
    expect(Math.hypot(tipX! - x!, tipY! - y!) * UNIT).toBeCloseTo(LONE.arm);
    expect(Math.abs(tipY! - center)).toBeLessThan(Math.abs(y! - center));
  }
  // Each lane starts its row at a place of its own.
  const phase = new Set(all.map(([x]) => Math.round((x! * UNIT) % LONE.apart)));
  expect(phase.size).toBeGreaterThan(15);
  const tracks = lampsOf({ lanes: lanes.map((one) => ({ ...one, track: true })) });
  expect(tracks.length).toBeLessThan(all.length / 2);
  expect(tracks.length).toBeGreaterThan(0);
});

it('keeps them off each other and off the streets with streetlights', () => {
  const lit = [lanes[10]!.points];
  const all = lampsOf({ lanes, lit });
  all.forEach(([x, y], i) => {
    expect(Math.abs(y! - lit[0]![0]!.y) * UNIT).toBeGreaterThanOrEqual(LONE.lit);
    for (const [u, v] of all.slice(i + 1))
      expect(Math.hypot(u! - x!, v! - y!) * UNIT).toBeGreaterThanOrEqual(LONE.own);
  });
});

it('puts them at the same places whichever tile a lane is cut by, and whichever way it runs', () => {
  const one = [lane(7)];
  const whole = lampsOf({ lanes: one }).map(([x]) => x!);
  const turned = lampsOf({ lanes: [{ ...one[0]!, points: [...one[0]!.points].reverse() }] });
  expect(turned.map(([x]) => x!).sort((a, b) => a - b)).toEqual([...whole].sort((a, b) => a - b));
  // The same lane, 1000 units farther east in the world and west in the tile.
  const points = [
    { x: -1000, y: 2000 },
    { x: EXTENT - 1000, y: 2000 },
  ];
  const moved = lampsOf({ lanes: [lane(7, 2000, { points })] }, { x: 1000, y: 0 });
  const kept = whole.filter((x) => x >= 1000).map((x) => x - 1000);
  moved.forEach(([x], i) => expect(x).toBeCloseTo(kept[i]!, 3));
  expect(moved).toHaveLength(kept.length);
});

it('has them at the same places from every zoom, and from tiles of another row', () => {
  // Lanes that run north, where one tile ends and the next begins.
  const [lng, lat, z] = [123.19, 13.62, 16];
  const size = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * size);
  const y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size);
  /** Where they are, in units of the finest zoom. */
  const from = (up: number, row = 0, column = 0) => {
    const tile = { z: z - up, x: (x >> up) + column, y: (y >> up) + row };
    const scale = 2 ** up;
    const origin = { x: tile.x * TILE, y: tile.y * TILE };
    const lanes = Array.from({ length: 12 }, (_, i) => {
      const line = [-0.02, 0.02].map((by) => lngLatToTile(tile, lng + i * 0.0006, lat + by));
      return { points: line, width: 6, id: i + 1 };
    });
    const across = MERCATOR_METERS / (TILE * 2 ** tile.z);
    const flat = placeLoneLamps({ ...none, lanes }, metersPerUnit(tile), across, TILE, origin);
    return Array.from({ length: flat.length / LAMP_STRIDE }, (_, i) =>
      [0, 1].map((k) => (flat[i * LAMP_STRIDE + k]! + (k ? origin.y : origin.x)) * scale),
    );
  };
  const near = 3 / metersPerUnit({ z, x, y });
  const same = (one: number[][], other: number[][]) =>
    one.filter(([u, v]) => other.some(([s, t]) => Math.hypot(u! - s!, v! - t!) < near)).length;
  const fine = [-1, 0, 1].flatMap((row) => [-1, 0, 1].flatMap((column) => from(0, row, column)));
  const coarse = from(1);
  expect(coarse.length).toBeGreaterThan(20);
  expect(same(coarse, fine) / coarse.length).toBeGreaterThan(0.95);
  // Those of a lane are on one lattice from row to row.
  const step = (LONE.apart / MERCATOR_METERS) * TILE * size;
  const rests = fine.filter(([u]) => Math.abs(u! - fine[0]![0]!) < 2).map(([, v]) => (v! / step) % 1); // prettier-ignore
  expect(rests.length).toBeGreaterThan(3);
  for (const rest of rests) expect(rest).toBeCloseTo(rests[0]!, 3);
});

it('hangs one on a wall of some of the houses in a field, and on none in town', () => {
  const house = (id: number, x: number, y: number) => ({
    id,
    ring: [
      { x, y },
      { x: x + 40, y },
      { x: x + 40, y: y + 24 },
      { x, y: y + 24 },
      { x, y },
    ],
  });
  const cottages = Array.from({ length: 200 }, (_, i) =>
    house(i + 1, (i % 20) * 200, Math.floor(i / 20) * 400),
  );
  const field = [
    { x: 0, y: 0 },
    { x: EXTENT, y: 0 },
    { x: EXTENT, y: 1990 },
    { x: 0, y: 1990 },
    { x: 0, y: 0 },
  ];
  const all = lampsOf({ cottages, fields: [[field]] });
  expect(all.length).toBeGreaterThan(25);
  expect(all.length).toBeLessThan(65);
  for (const [x, y, , , tipX, tipY] of all) {
    expect(y).toBeLessThan(2000 + LONE.field / UNIT);
    // On a wall, and its light outside.
    const [inX, inY] = [tipX! % 200, tipY! % 400];
    expect(inX > 0 && inX < 40 && inY > 0 && inY < 24).toBe(false);
    expect(Math.hypot(tipX! - x!, tipY! - y!) * UNIT).toBeCloseTo(LONE.wall);
  }
  expect(lampsOf({ cottages })).toEqual([]);
});
