/**
 * How much ground drains to each street (10-runoff.ts): the land around it, up to the next street,
 * the water, or the open fields, which keep their rain.
 */
import type { Spot, StreetGraph } from './runoff-graph';
import { onStretch, outlineOf, type Shape, type Stretch, type Water } from './runoff-water';

const CELL_M = 10;
const CELL_HA = CELL_M ** 2 / 10_000;
/** How far the ground is from the street that it drains to, m. */
const REACH_M = 60;
/** Ground farther than this from any building is a field, but for the street's own verge, m. */
const BUILT_M = 30;
const VERGE_M = 10;

/** Hectares that drain to each piece of a street: to the half at its `a`, and at its `b`. */
export type Ground = { a: Float64Array; b: Float64Array };

export function groundOf(graph: StreetGraph, water: Water, buildings: readonly Shape[]): Ground {
  const ground = {
    a: new Float64Array(graph.pieces.length),
    b: new Float64Array(graph.pieces.length),
  };
  if (!graph.pieces.length) return ground;
  const [west, east] = graph.spots.reduce(
    ([low, high], [x]) => [Math.min(low, x), Math.max(high, x)],
    [Infinity, -Infinity],
  );
  const [south, north] = graph.spots.reduce(
    ([low, high], [, y]) => [Math.min(low, y), Math.max(high, y)],
    [Infinity, -Infinity],
  );
  const across = Math.ceil((east - west + 2 * REACH_M) / CELL_M);
  const up = Math.ceil((north - south + 2 * REACH_M) / CELL_M);
  const column = (x: number) => (x - west + REACH_M) / CELL_M - 0.5;
  const row = (y: number) => (y - south + REACH_M) / CELL_M - 0.5;
  const middle = (i: number, j: number): Spot => [
    west - REACH_M + (i + 0.5) * CELL_M,
    south - REACH_M + (j + 0.5) * CELL_M,
  ];
  /** How near the closest of some lines is to the middle of each cell, m. */
  const field = () => new Float32Array(across * up).fill(Infinity);
  const nearer = (
    distances: Float32Array,
    { a, b }: Stretch,
    reach: number,
    found?: (cell: number, along: number) => void,
  ) => {
    const from = Math.max(0, Math.ceil(row(Math.min(a[1], b[1]) - reach)));
    const to = Math.min(up - 1, Math.floor(row(Math.max(a[1], b[1]) + reach)));
    const first = Math.max(0, Math.ceil(column(Math.min(a[0], b[0]) - reach)));
    const last = Math.min(across - 1, Math.floor(column(Math.max(a[0], b[0]) + reach)));
    for (let j = from; j <= to; j++)
      for (let i = first; i <= last; i++) {
        const { t, off } = onStretch(middle(i, j), { a, b });
        const cell = j * across + i;
        if (off > reach || Math.fround(off) >= distances[cell]!) continue;
        distances[cell] = off;
        found?.(cell, t);
      }
  };
  const fill = (distances: Float32Array, shape: Shape) => {
    const stretches = outlineOf(shape);
    const ys = stretches.map(({ a }) => a[1]);
    const from = Math.max(0, Math.ceil(row(ys.reduce((a, b) => Math.min(a, b)))));
    const to = Math.min(up - 1, Math.floor(row(ys.reduce((a, b) => Math.max(a, b)))));
    for (let j = from; j <= to; j++) {
      const [, y] = middle(0, j);
      const crossed = stretches
        .filter(({ a, b }) => a[1] > y !== b[1] > y)
        .map(({ a, b }) => a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
        .sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossed.length; k += 2) {
        const last = Math.min(across - 1, Math.floor(column(crossed[k + 1]!)));
        for (let i = Math.max(0, Math.ceil(column(crossed[k]!))); i <= last; i++)
          distances[j * across + i] = 0;
      }
    }
  };

  const toStreet = field();
  const nearest = new Int32Array(across * up).fill(-1);
  const along = new Float32Array(across * up);
  graph.pieces.forEach(({ a, b }, piece) =>
    nearer(toStreet, { a: graph.spots[a]!, b: graph.spots[b]! }, REACH_M, (cell, t) => {
      nearest[cell] = piece;
      along[cell] = t;
    }),
  );
  const toWater = field();
  for (const stretch of water.stretches) nearer(toWater, stretch, REACH_M);
  for (const shape of water.shapes) fill(toWater, shape);
  const toBuilding = field();
  for (const shape of buildings) {
    for (const stretch of outlineOf(shape)) nearer(toBuilding, stretch, BUILT_M);
    fill(toBuilding, shape);
  }
  nearest.forEach((piece, cell) => {
    if (piece < 0 || toWater[cell]! <= toStreet[cell]!) return;
    if (toBuilding[cell] === Infinity && toStreet[cell]! > VERGE_M) return;
    ground[along[cell]! < 0.5 ? 'a' : 'b'][piece]! += CELL_HA;
  });
  return ground;
}
