/**
 * How far a river has drawn back from its mapped banks, or stands over them, on one day of the year
 * (`YearNow.river`, life/year.ts): −1 at its lowest, 0 at the banks, 1 at its fullest. The tile
 * worker lays a strip of quads along each bank for both (raster/banks.ts); the map draws them as far
 * as the level goes (shaders/cell.ts), and what is not drawn from the map's cells asks here, of the
 * very same quads, so that a boat, a bird and the picture agree on where the water ends.
 *
 * Everything is in a tile's own units and has no state: `banks` is `LifeGeometry.banks`, or
 * undefined where a tile has no river. A tile knows the banks inside it and a little past its edges,
 * so ask the tile that a place is in.
 */

/**
 * Numbers a sample of a bank: the bank itself, x and y; the water's edge at its lowest, and at its
 * fullest; how much of a sandbar it is there, 0–1; and 1 for the first sample of a bank.
 */
export const BANK_STRIDE = 8;

/**
 * What a cell of a river is, in the variant byte of `water_area` and `water_river` (0 is any other
 * water) but for the bed, which has a class of its own: mapped water, land that high water covers,
 * and one mapped only as a line.
 */
export const RiverPart = { water: 1, flood: 2, bed: 3, brook: 4 } as const;
/** How far from the water the bed is as dry as it gets, m; and how much of a line is gravel then. */
export const BED_RISE_M = 8;
export const BROOK_GRAVEL = 0.4;

/** How much of a strip is out of the water, and how much of the land beside it is under, 0–1. */
export const drawnBack = (river: number): number => Math.min(1, Math.max(0, -river));
export const risen = (river: number): number => Math.min(1, Math.max(0, river));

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
  if (!banks?.length || river === 0) return 0;
  const bins = indexOf(banks);
  let nearest = reach * reach,
    shift = 0;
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
        const part = river < 0 ? LOW : HIGH;
        const most = (at: number) =>
          Math.hypot(banks[at + part]! - banks[at]!, banks[at + part + 1]! - banks[at + 1]!);
        shift = -river * (most(a) * (1 - t) + most(b) * t);
      }
  return shift;
}

/**
 * The color some of a river's water takes, and how much of it: brown with silt in the rains, clearer
 * and a little green when it is low. The rest stays blue, so that it is still water from far out.
 */
export function riverTone(river: number): [red: number, green: number, blue: number, share: number] {
  const murk = Math.min(1, Math.max(0, (river - 0.15) / 0.75));
  return river < 0 ? [0.3, 0.85, 0.72, -0.45 * river] : [0.84, 0.62, 0.38, 0.58 * murk];
}
/** Whether that color is in this character: it drifts in streaks. After `cellHashGlsl`. */
export const siltGlsl = /* glsl */ `
bool silty(ivec2 site, float share) {
  int row = site.y & 4095;
  float dice = float(cellHash(ivec2((site.x + 5 * (row & 3)) >> 3 & 4095, row >> 1)) & 255u) / 255.0;
  return 0.75 * dice + 0.25 * float(cellHash(ivec2(site.x >> 1 & 4095, row)) & 255u) / 255.0 < share;
}
`;
