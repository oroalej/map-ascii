import { expect, it } from 'vitest';
import { BANK_STRIDE, FLOOD_REACH, isBed } from '../life/river-level';
import { BANK_KIND } from '../life/river-look';
import { bankMesh, BANKS, isRiver, packBanks, riverBanks, type Bank } from './banks';
import { EXTENT, insidePolygon, metersPerUnit, type TilePoint } from './tile-space';

const tile = { z: 16, x: 55192, y: 30266 };
const unitMeters = metersPerUnit(tile);
const units = (meters: number) => meters / unitMeters;
/** A river that winds from west to east through two tiles, so wide, m; x counts on past the first. */
const middle = (x: number) => 2048 + units(90) * Math.sin((x / units(420)) * 2 * Math.PI);
const river = (wide: number, from = 0) => {
  const xs = Array.from({ length: 141 }, (_, i) => -80 + (i * (EXTENT + 160)) / 140);
  const at = (side: number) =>
    xs.map((x) => ({ x, y: Math.round(middle(x + from) + side * units(wide / 2)) }));
  const line = at(0);
  return { polygon: [[...at(-1), ...at(1).reverse()]], line };
};
const banksOf = (wide: number, from = 0) => {
  const { polygon, line } = river(wide, from);
  return {
    polygon,
    line,
    banks: riverBanks(
      [{ id: 7, polygon }],
      [line],
      { ...tile, x: tile.x + from / EXTENT },
      unitMeters,
    ),
  };
};
type Sample = { at: TilePoint; low: TilePoint; high: TilePoint; sand: number; first: boolean };
const samplesOf = ({ samples }: Bank): Sample[] =>
  Array.from({ length: samples.length / BANK_STRIDE }, (_, i) => {
    const [x, y, lx, ly, hx, hy, sand, first] = samples.slice(i * BANK_STRIDE) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return {
      at: { x, y },
      low: { x: lx, y: ly },
      high: { x: hx, y: hy },
      sand,
      first: first > 0,
    };
  });
const apart = (a: TilePoint, b: TilePoint) => Math.hypot(a.x - b.x, a.y - b.y) * unitMeters;

it('takes a water for a river by the line that runs through it, and leaves ponds out', () => {
  const { polygon, line } = river(60);
  const pond = [
    [
      { x: 100, y: 100 },
      { x: 400, y: 100 },
      { x: 400, y: 400 },
    ],
  ];
  expect(isRiver(polygon, 'natural=water', [line])).toBe(true);
  expect(isRiver(pond, 'natural=water', [line])).toBe(false);
  // One whose line is in no tile still runs out of this one, unlike a pool.
  expect(isRiver(polygon, 'natural=water', [])).toBe(true);
  expect(isRiver(polygon, 'leisure=swimming_pool', [])).toBe(false);
});

it('leaves a pond out that lies across the tile’s edge, with a river beside it or without', () => {
  const box = (x: number, y: number, wide: number, tall: number) => [
    [
      { x, y },
      { x: x + wide, y },
      { x: x + wide, y: y + tall },
      { x, y: y + tall },
    ],
  ];
  const { line } = river(60);
  // Cut on one side, and at a corner.
  for (const pond of [box(EXTENT - 200, 300, 280, 240), box(-80, -80, 400, 300)])
    for (const lines of [[], [line]]) {
      expect(isRiver(pond, 'natural=water', lines)).toBe(false);
      // It is mapped as one, whatever its shape in this tile.
      expect(isRiver(pond, 'waterway=riverbank', lines)).toBe(true);
    }
  // And a lake that the tile is all of.
  const lake = box(-80, -80, EXTENT + 160, EXTENT + 160);
  expect(isRiver(lake, 'natural=water', [])).toBe(false);
});

it('leaves a bank in its margin to the tile that it is in', () => {
  // The outside of a bend that comes no further than the margin, 35 m wide where it goes on.
  const bend = Array.from({ length: 21 }, (_, i) => ({
    x: Math.round(-80 + 60 * Math.sin((i / 20) * Math.PI)),
    y: 1500 + i * 50,
  }));
  expect(isRiver([bend], 'natural=water', [])).toBe(true);
  expect(riverBanks([{ id: 1, polygon: [bend] }], [], tile, unitMeters)).toEqual([]);
  // A little further, and what is in the tile is there, with nothing that lies wholly outside.
  const further = bend.map(({ x, y }) => ({ x: x < -79 ? x : x + 40, y }));
  const banks = riverBanks([{ id: 1, polygon: [further] }], [], tile, unitMeters);
  const samples = banks.flatMap(samplesOf);
  expect(samples.some(({ at }) => at.x >= 0)).toBe(true);
  samples.forEach(({ at, first }, i) => {
    if (!first) expect(Math.max(at.x, samples[i - 1]!.at.x)).toBeGreaterThanOrEqual(0);
  });
});

it('lays a strip along both banks, but not where the tile cuts the river', () => {
  const { banks, polygon } = banksOf(60);
  expect(banks).toHaveLength(2);
  for (const bank of banks) {
    expect(bank.id).toBe(7);
    const samples = samplesOf(bank);
    for (let i = 1; i < samples.length; i++) {
      const step = apart(samples[i - 1]!.at, samples[i]!.at);
      expect(step).toBeLessThan(BANKS.step[0] + 1);
      // Along the margin it would step straight across.
      expect(Math.abs(samples[i]!.at.x - samples[i - 1]!.at.x)).toBeGreaterThan(0);
    }
    // Past the tile its margin cuts the river, and with it what lies ahead of a bank.
    for (const { at, low, high } of samples.filter(({ at }) => at.x > 0 && at.x < EXTENT)) {
      expect(insidePolygon(polygon, low)).toBe(true);
      expect(insidePolygon(polygon, high)).toBe(false);
      expect(apart(at, high)).toBeGreaterThan(1);
      expect(apart(at, high)).toBeLessThanOrEqual(BANKS.over[1] * FLOOD_REACH * 1.5);
    }
  }
});

it('has no bank where two polygons of one river meet', () => {
  const { polygon, line } = river(60);
  const half = (from: number, to: number) => {
    const ring = polygon[0]!.filter(({ x }) => x >= from && x <= to);
    return { id: 7, polygon: [ring] };
  };
  const cut = polygon[0]![70]!.x;
  const banks = riverBanks(
    [half(-Infinity, cut), half(cut, Infinity)],
    [line],
    tile,
    unitMeters,
  ).flatMap(samplesOf);
  // Every sample is on one of the two sides, none on the way across at the seam.
  for (const { at } of banks)
    expect(Math.abs(Math.abs(at.y - middle(at.x)) - units(30))).toBeLessThan(units(1.5));
});

it('leaves mud and bars, more at some places than others, and never closes the channel', () => {
  for (const wide of [28, 70]) {
    const { banks, line, polygon } = banksOf(wide);
    const packed = packBanks(banks);
    let water = 0,
      dry = 0,
      most = 0;
    for (const { x } of line.filter(({ x }) => x > 0 && x < EXTENT)) {
      let across = 0,
        open = 0;
      for (let y = middle(x) - units(wide); y < middle(x) + units(wide); y += units(0.5)) {
        if (!insidePolygon(polygon, { x, y })) continue;
        across++;
        if (!isBed(packed, x, y, -1)) open++;
      }
      // Its middle always runs.
      expect(isBed(packed, x, middle(x), -1)).toBe(false);
      expect(open).toBeGreaterThan(0);
      water += across;
      dry += across - open;
      most = Math.max(most, 1 - open / across);
    }
    expect(dry / water).toBeGreaterThan(0.15);
    expect(dry / water).toBeLessThan(0.4);
    expect(most).toBeGreaterThan(0.3);
    expect(most).toBeLessThan(0.65);
  }
});

it('has sand on a wide river and only mud on a narrow one', () => {
  const sandiest = (wide: number) =>
    Math.max(...banksOf(wide).banks.flatMap((bank) => samplesOf(bank).map(({ sand }) => sand)));
  expect(sandiest(28)).toBe(0);
  expect(sandiest(70)).toBeGreaterThan(0.6);
});

it('goes on at the same width in the next tile', () => {
  const here = banksOf(60).banks,
    there = banksOf(60, EXTENT).banks;
  const reach = (banks: readonly Bank[], x: number, side: number) => {
    const samples = banks
      .flatMap(samplesOf)
      .filter(({ at }) => Math.sign(at.y - middle(at.x + (banks === there ? EXTENT : 0))) === side);
    const nearest = samples.reduce((a, b) => (Math.abs(a.at.x - x) < Math.abs(b.at.x - x) ? a : b));
    return apart(nearest.at, nearest.low);
  };
  for (const side of [-1, 1])
    expect(Math.abs(reach(here, EXTENT, side) - reach(there, 0, side))).toBeLessThan(2.5);
});

it('gives each sample a kind, in stretches, the same one where the next tile goes on', () => {
  const kinds = (from: number) =>
    banksOf(60, from).banks.flatMap(({ samples }) =>
      Array.from({ length: samples.length / BANK_STRIDE }, (_, i) => {
        const [x, y] = samples.slice(i * BANK_STRIDE);
        return { x: x! + from, y: y!, kind: samples[i * BANK_STRIDE + BANK_KIND]! };
      }),
    );
  const [here, there] = [kinds(0), kinds(EXTENT)];
  expect(new Set(here.map(({ kind }) => kind)).size).toBeGreaterThan(2);
  // In the margins both have the same stretch of river.
  let [both, alike] = [0, 0];
  for (const { x, y, kind } of here) {
    const twin = there.find((one) => Math.hypot(one.x - x, one.y - y) < units(4));
    if (!twin) continue;
    both++;
    if (twin.kind === kind) alike++;
  }
  expect(both).toBeGreaterThan(2);
  expect(alike / both).toBeGreaterThan(0.8);
});

it('has the mesh hold the bed first and then the high water, a quad from sample to sample', () => {
  const { banks } = banksOf(60);
  const all = banks.flatMap(samplesOf);
  const samples = all.length;
  const mesh = bankMesh(banks, unitMeters);
  expect(mesh.bed).toBe(all.filter(({ first }) => !first).length * 6);
  expect(mesh.indices).toHaveLength(2 * mesh.bed);
  expect(mesh.positions).toHaveLength(samples * 2 * 2 * 2);
  expect(Math.max(...mesh.indices)).toBe(samples * 4 - 1);
  expect(packBanks([])).toBeUndefined();
});
