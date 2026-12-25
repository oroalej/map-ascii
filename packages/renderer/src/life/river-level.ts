/**
 * How far a river has drawn back from its mapped banks, or stands over them, on one day of the year
 * (`YearNow.river`, life/year.ts): −1 at its lowest, 0 at the banks, 1 at its fullest, and up to 2
 * after rain on the mountain. The tile worker lays a strip of quads along each bank for
 * both (raster/banks.ts); the map draws them as far as the level goes (shaders/cell.ts), and what is
 * not drawn from the map's cells asks here, of the very same quads, so that a bird, whoever is set
 * down there and the picture agree on where the water ends.
 *
 * Everything is in a tile's own units and has no state: `banks` is `LifeGeometry.banks`, or
 * undefined where a tile has no river. A tile has the banks that lie in it, and what they bare or
 * cover may reach into the next: near an edge, ask that one too.
 */
import { BANK_KIND, BANK_STRIDE, risen } from './river-look';
export {
  BANK_KIND,
  BANK_STRIDE,
  BankKind,
  FLOOD_REACH,
  RiverPart,
  risen,
  riverTone,
} from './river-look';

/** How much of a strip is out of the water, 0–1; of the land beside it so much is under (`risen`). */
export const drawnBack = (river: number): number => Math.min(1, Math.max(0, -river));

/** Where in a sample the far edge of each strip is. */
const LOW = 2;
const HIGH = 4;

/** Tile units a bin of the index below: some 37 m at zoom 16. */
const BIN = 256;
const binOf = (x: number, y: number) =>
  (Math.floor(x / BIN) + 512) * 4096 + Math.floor(y / BIN) + 512;
/** By the array itself: a tile's banks never change. Each bin holds the quads that reach into it. */
const indexes = new WeakMap<Float32Array, Map<number, number[]>>();
function indexOf(banks: Float32Array): Map<number, number[]> {
  let bins = indexes.get(banks);
  if (bins) return bins;
  indexes.set(banks, (bins = new Map<number, number[]>()));
  for (let b = BANK_STRIDE; b < banks.length; b += BANK_STRIDE) {
    if (banks[b + 7]) continue;
    const xs = [],
      ys = [];
    for (const at of [b - BANK_STRIDE, b])
      for (const part of [0, LOW, HIGH]) {
        xs.push(banks[at + part]!);
        ys.push(banks[at + part + 1]!);
      }
    const [x1, y1] = [Math.max(...xs), Math.max(...ys)];
    for (let x = Math.floor(Math.min(...xs) / BIN) * BIN; x <= x1; x += BIN)
      for (let y = Math.floor(Math.min(...ys) / BIN) * BIN; y <= y1; y += BIN) {
        const key = binOf(x, y);
        const bin = bins.get(key);
        if (bin) bin.push(b);
        else bins.set(key, [b]);
      }
  }
  return bins;
}

/**
 * How far across a strip a place is, from 0 at the mapped bank to 1 at its far edge, or Infinity off
 * it: what the cell pass interpolates over the same two triangles of each quad (`bankTriangles`).
 */
function across(banks: Float32Array | undefined, x: number, y: number, far: number): number {
  let least = Infinity;
  if (!banks?.length) return least;
  for (const b of indexOf(banks).get(binOf(x, y)) ?? []) {
    const a = b - BANK_STRIDE;
    for (const [p, q, r] of [
      [a, a + far, b],
      [b, a + far, b + far],
    ] as const) {
      const px = banks[p]!,
        py = banks[p + 1]!;
      const qx = banks[q]! - px,
        qy = banks[q + 1]! - py,
        rx = banks[r]! - px,
        ry = banks[r + 1]! - py;
      const area = qx * ry - qy * rx;
      if (area === 0) continue;
      const u = ((x - px) * ry - (y - py) * rx) / area,
        v = (qx * (y - py) - qy * (x - px)) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      // The first triangle has one corner at the far edge, the second two.
      least = Math.min(least, p === a ? u : u + v);
    }
  }
  return least;
}

/** Whether a place on the mapped river lies dry: its mud and its sandbars. */
export const isBed = (banks: Float32Array | undefined, x: number, y: number, river: number) =>
  river < 0 && across(banks, x, y, LOW) <= drawnBack(river);

/** Whether a place on the land beside it is under water. */
export const isFlooded = (banks: Float32Array | undefined, x: number, y: number, river: number) =>
  river > 0 && across(banks, x, y, HIGH) <= risen(river);

/** The piece of a bank nearest to a place: where in `banks` it ends, and how far along it that is, 0–1. */
function nearestBank(banks: Float32Array, x: number, y: number, reach: number) {
  const bins = indexOf(banks);
  let nearest = reach * reach,
    found: { b: number; t: number } | undefined;
  for (let i = Math.floor((x - reach) / BIN) * BIN; i <= x + reach; i += BIN)
    for (let j = Math.floor((y - reach) / BIN) * BIN; j <= y + reach; j += BIN)
      for (const b of bins.get(binOf(i, j)) ?? []) {
        const a = b - BANK_STRIDE;
        const dx = banks[b]! - banks[a]!,
          dy = banks[b + 1]! - banks[a + 1]!;
        const along = ((x - banks[a]!) * dx + (y - banks[a + 1]!) * dy) / (dx * dx + dy * dy || 1);
        const t = Math.min(1, Math.max(0, along));
        const far = (x - banks[a]! - t * dx) ** 2 + (y - banks[a + 1]! - t * dy) ** 2;
        if (far >= nearest) continue;
        nearest = far;
        found = { b, t };
      }
  return found;
}

/** What the bank nearest to a place is made of, if there is one within `reach`. */
export function bankKind(
  banks: Float32Array | undefined,
  x: number,
  y: number,
  reach = BIN,
): number | undefined {
  const near = banks?.length ? nearestBank(banks, x, y, reach) : undefined;
  return near && banks![near.b - (near.t < 0.5 ? BANK_STRIDE : 0) + BANK_KIND];
}

/**
 * How far the water's edge has gone from the mapped bank, at the bank nearest to a place: into the
 * river when it is low, over the land, below 0, when it is high; 0 with no bank within `reach`. In
 * tile units, as everything here. A boat that keeps `d` off the mapped bank keeps `d` off the water's
 * edge at `d + edgeShift(…)`.
 */
export function edgeShift(
  banks: Float32Array | undefined,
  x: number,
  y: number,
  river: number,
  reach = BIN,
): number {
  const near = banks?.length && river !== 0 ? nearestBank(banks, x, y, reach) : undefined;
  if (!near) return 0;
  const { b, t } = near;
  const part = river < 0 ? LOW : HIGH;
  const most = (at: number) =>
    Math.hypot(banks![at + part]! - banks![at]!, banks![at + part + 1]! - banks![at + 1]!);
  return (river < 0 ? -river : -risen(river)) * (most(b - BANK_STRIDE) * (1 - t) + most(b) * t);
}
