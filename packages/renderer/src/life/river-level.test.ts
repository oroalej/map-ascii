import { expect, it } from 'vitest';
import { classId } from '../classes';
import { bankMesh, packBanks, riverBanks } from '../raster/banks';
import { EXTENT, insidePolygon, metersPerUnit } from '../raster/tile-space';
import {
  drawnBack,
  edgeShift,
  FLOOD_REACH,
  isBed,
  isFlooded,
  risen,
  riverTone,
} from './river-level';
import { riverWhile } from './river-look';

const tile = { z: 16, x: 55192, y: 30266 };
const unitMeters = metersPerUnit(tile);
const units = (meters: number) => meters / unitMeters;
const WIDE = 70;
const middle = (x: number) => 2048 + units(80) * Math.sin(x / units(70));
const xs = Array.from({ length: 141 }, (_, i) => -80 + (i * (EXTENT + 160)) / 140);
const side = (off: number) =>
  xs.map((x) => ({ x: Math.round(x), y: Math.round(middle(x) + units(off)) }));
const polygon = [[...side(-WIDE / 2), ...side(WIDE / 2).reverse()]];
const banks = riverBanks([{ id: 1, polygon }], [side(0)], tile, unitMeters);
const packed = packBanks(banks)!;
const mesh = bankMesh(banks, unitMeters);
const LEVELS = [-1, -0.6, -0.25, 0, 0.3, 1, 1.4, 2];

/** What the cell pass draws there: `a_surface.x` over the mesh's triangles, kept as shaders/cell.ts does. */
function drawn(x: number, y: number, river: number): 'bed' | 'flood' | undefined {
  if (river === 0) return;
  const [from, to] = river < 0 ? [0, mesh.bed] : [mesh.bed, mesh.indices.length];
  for (let i = from; i < to; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = mesh.indices[i + k]!;
      return {
        x: mesh.positions[v * 2]!,
        y: mesh.positions[v * 2 + 1]!,
        share: mesh.surface![v * 4]!,
      };
    }) as [Corner, Corner, Corner];
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (area === 0) continue;
    const u = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / area;
    const v = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const share = a.share + u * (b.share - a.share) + v * (c.share - a.share);
    if (share > (river < 0 ? -river : risen(river))) continue;
    return mesh.meta[mesh.indices[i]! * 4] === classId('river_bed') ? 'bed' : 'flood';
  }
  return;
}
type Corner = { x: number; y: number; share: number };

it('says of every place what the map draws there, at every level', () => {
  const wrong: string[] = [];
  const seen = { bed: 0, flood: 0, none: 0 };
  for (const river of LEVELS)
    for (let i = 0; i < 260; i++) {
      // Off the lattice of whole units, where a place would be on an edge of two triangles.
      const x = 40.37 + ((i * 1597) % 4000) + 0.11;
      const y = middle(x) + units(((i * 37) % 90) - 45) + 0.23;
      const is = drawn(x, y, river);
      seen[is ?? 'none']++;
      if (isBed(packed, x, y, river) !== (is === 'bed')) wrong.push(`bed ${x},${y} at ${river}`);
      if (isFlooded(packed, x, y, river) !== (is === 'flood'))
        wrong.push(`flood ${x},${y} at ${river}`);
    }
  expect(wrong).toEqual([]);
  expect(seen.bed).toBeGreaterThan(60);
  expect(seen.flood).toBeGreaterThan(15);
});

it('has the bed only on the mapped river, and high water only beside it', () => {
  for (let i = 0; i < 400; i++) {
    const p = {
      x: 60.4 + ((i * 1597) % 3900),
      y: 2048 + units(((i * 53) % 240) - 120) + 0.3,
    };
    if (isBed(packed, p.x, p.y, -1)) expect(insidePolygon(polygon, p)).toBe(true);
    if (isFlooded(packed, p.x, p.y, 2)) expect(insidePolygon(polygon, p)).toBe(false);
  }
});

it('moves the edge the way the water goes, as far as the picture does', () => {
  const samples = packed.length / 8;
  for (let i = 5; i < samples - 5; i += 7) {
    const [x, y, lowX, lowY, highX, highY, , first] = packed.slice(i * 8) as unknown as number[];
    if (first || packed[(i + 1) * 8 + 7]) continue;
    const back = Math.hypot(lowX! - x!, lowY! - y!),
      over = Math.hypot(highX! - x!, highY! - y!);
    expect(edgeShift(packed, x!, y!, -1)).toBeCloseTo(back, 3);
    expect(edgeShift(packed, x!, y!, -0.5)).toBeCloseTo(back / 2, 3);
    expect(edgeShift(packed, x!, y!, 1)).toBeCloseTo(-over / FLOOD_REACH, 3);
    expect(edgeShift(packed, x!, y!, 2)).toBeCloseTo(-over, 3);
    expect(edgeShift(packed, x!, y!, 0)).toBe(0);
  }
  // Nothing near, and a tile that has no river.
  expect(edgeShift(packed, 2048, -3000, -1)).toBe(0);
  expect(edgeShift(undefined, 2048, 2048, -1)).toBe(0);
  expect(isBed(undefined, 2048, 2048, -1)).toBe(false);
  expect(isFlooded(undefined, 2048, 2048, 1)).toBe(false);
});

it('stands at its mapped banks while boats go by them, in a procession or a story', () => {
  for (const river of [-1, -0.3, 0, 0.5]) {
    expect(riverWhile(river, undefined, false)).toBe(river);
    // On land the water is nothing to it.
    expect(riverWhile(river, 'parade', false)).toBe(river);
    expect(riverWhile(river, 'fluvial', false)).toBe(0);
    expect(riverWhile(river, undefined, true)).toBe(0);
  }
});

it('keeps to its limits, whatever the level', () => {
  expect([-3, -1, -0.5, 0, 1].map(drawnBack)).toEqual([1, 1, 0.5, 0, 0]);
  expect([3, 2, 0, -1].map(risen)).toEqual([1, 1, 0, 0]);
  // The year alone covers the first part of the land beside it, and rain on the mountain the rest.
  expect(risen(1)).toBeCloseTo(1 / FLOOD_REACH);
  expect(risen(0.5)).toBeCloseTo(risen(1) / 2);
  expect(risen(1.5)).toBeGreaterThan(risen(1) * 2);
});

it('silts in the rains but never all of it, greens a little when low, and is as it was between', () => {
  const at = (river: number) => {
    const [r, g, b, far] = riverTone(river);
    return { r, g, b, far };
  };
  expect(at(0).far).toBeCloseTo(0);
  expect(at(0.15).far).toBe(0);
  const full = at(1),
    low = at(-1);
  expect(full.r).toBeGreaterThan(full.g);
  expect(full.g).toBeGreaterThan(full.b);
  expect(low.g).toBeGreaterThan(Math.max(low.r, low.b));
  // More of it stays blue than not, or a narrow river reads as mud.
  expect(full.far).toBeCloseTo(0.45);
  expect(low.far).toBeLessThan(0.5);
  for (const [a, b] of [
    [0.3, 0.6],
    [0.6, 0.9],
  ] as const)
    expect(at(a).far).toBeLessThan(at(b).far);
});

it('comes down from the mountain nearly all mud, also in a dry month', () => {
  for (const river of [-1, 0, 1]) {
    const [red, green, blue, share] = riverTone(river, 1);
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
    expect(share).toBeCloseTo(0.85);
    expect(riverTone(river, 0.5)[3]).toBeLessThan(share);
  }
});
