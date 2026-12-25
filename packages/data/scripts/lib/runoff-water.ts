/**
 * Where a city's streets give their rainwater to open water (10-runoff.ts): the few places on each
 * bank that it would run to, and how it pours there.
 */
import type { AtlasFeature } from '../03-normalize';
import { lines } from './road-geometry';
import { connected, type Frame, type Spot, type StreetGraph } from './runoff-graph';

/** Outlines and holes alike: a place is inside if a way out of it crosses an odd number of them. */
export type Shape = Spot[][];
/** One straight stretch of a line, or of a shape's outline. */
export type Stretch = { a: Spot; b: Spot; shape?: Shape };
export type Water = { stretches: Stretch[]; shapes: Shape[] };

/** A pond or a pool smaller than this is nowhere for a street's water to go, m². */
const BASIN_M2 = 1000;

const shapeOf = ({ geometry: g }: AtlasFeature, frame: Frame): Shape =>
  (g.type === 'Polygon'
    ? g.coordinates
    : g.type === 'MultiPolygon'
      ? g.coordinates.flat()
      : []
  ).map((ring) => ring.map(frame.toMeters));
const sizeOf = (shape: Shape) =>
  Math.abs(
    shape
      .flatMap((ring) => ring.slice(1).map((b, i) => ring[i]![0] * b[1] - b[0] * ring[i]![1]))
      .reduce((sum, twice) => sum + twice / 2, 0),
  );
export const alongLine = (line: readonly Spot[]): Stretch[] =>
  line.slice(1).map((b, i) => ({ a: line[i]!, b }));
export const outlineOf = (shape: Shape): Stretch[] =>
  shape.flatMap((ring) => alongLine(ring).map((stretch) => ({ ...stretch, shape })));

/** The rivers, creeks and larger waters. One that runs in a pipe counts, as the map shows it open. */
export function openWater(features: readonly AtlasFeature[], frame: Frame): Water {
  const water = features.filter(({ properties: p }) => p.class.startsWith('water_'));
  const shapes = water.map((f) => shapeOf(f, frame)).filter((shape) => sizeOf(shape) >= BASIN_M2);
  return {
    shapes,
    stretches: [
      ...water.flatMap(lines).flatMap((line) => alongLine(line.map(frame.toMeters))),
      ...shapes.flatMap(outlineOf),
    ],
  };
}

/** The shapes of the buildings that stand on the ground, as the map draws them. */
export const buildingShapes = (features: readonly AtlasFeature[], frame: Frame): Shape[] =>
  features
    .filter(({ properties: p }) => p.class.startsWith('building') && !p.detail_overhead)
    .map((f) => shapeOf(f, frame))
    .filter((shape) => shape.length > 0);

export const inShape = ([x, y]: Spot, shape: Shape) => {
  let inside = false;
  for (const ring of shape)
    ring.slice(1).forEach((b, i) => {
      const a = ring[i]!;
      if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
        inside = !inside;
    });
  return inside;
};

/** The nearest place on a stretch, its share along it, and how far it is. */
export function onStretch([x, y]: Spot, { a, b }: Stretch) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2)) : 0;
  const at: Spot = [a[0] + t * dx, a[1] + t * dy];
  return { at, t, off: Math.hypot(at[0] - x, at[1] - y) };
}

/** Stretches by the squares of the ground they cross, to look near a place without reading all. */
export function nearby(stretches: readonly Stretch[]) {
  const SQUARE_M = 40;
  const squares = new Map<string, Stretch[]>();
  const over = (a: Spot, b: Spot, reach: number, visit: (square: string) => void) => {
    const [x0, x1] = [Math.min(a[0], b[0]) - reach, Math.max(a[0], b[0]) + reach];
    const [y0, y1] = [Math.min(a[1], b[1]) - reach, Math.max(a[1], b[1]) + reach];
    for (let x = Math.floor(x0 / SQUARE_M); x <= Math.floor(x1 / SQUARE_M); x++)
      for (let y = Math.floor(y0 / SQUARE_M); y <= Math.floor(y1 / SQUARE_M); y++)
        visit(`${x},${y}`);
  };
  for (const stretch of stretches)
    over(stretch.a, stretch.b, 0, (square) => {
      const there = squares.get(square);
      if (there) there.push(stretch);
      else squares.set(square, [stretch]);
    });
  return {
    nearest(spot: Spot, reach: number) {
      let best: ({ stretch: Stretch } & ReturnType<typeof onStretch>) | undefined;
      over(spot, spot, reach, (square) => {
        for (const stretch of squares.get(square) ?? []) {
          const found = onStretch(spot, stretch);
          if (found.off <= (best?.off ?? reach) && found.off !== best?.off)
            best = { stretch, ...found };
        }
      });
      return best;
    },
    /** Whether one of them lies across the way from `a` to `b`. */
    between(a: Spot, b: Spot) {
      const side = (p: Spot, q: Spot, r: Spot) =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      let hit = false;
      over(a, b, 0, (square) => {
        hit ||= (squares.get(square) ?? []).some(
          ({ a: p, b: q }) =>
            side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0,
        );
      });
      return hit;
    },
  };
}
export type Nearby = ReturnType<typeof nearby>;

/** How far water is from a street for its rain to get there, m; and to be right at its side. */
const NEAR_M = 40;
const BESIDE_M = 8;
/** How far apart the places are that a street gives its water at, m: those by the water or at the
 * end of a street, and any others. */
const APART_M = { beside: 30, along: 250 };

export type Bank = NonNullable<ReturnType<Nearby['nearest']>>;
/** The nearest open water of each node, if its rain gets there: no building stands in the way. */
export const banksOf = (
  graph: StreetGraph,
  water: Nearby,
  buildings: Nearby,
): (Bank | undefined)[] =>
  graph.spots.map((spot) => {
    const bank = water.nearest(spot, NEAR_M);
    return bank && !(bank.off > 1 && buildings.between(spot, bank.at)) ? bank : undefined;
  });

/**
 * The nodes whose streets end in open water. A bank isn't one long drain: on each stretch of streets
 * along it they are the ones right at it, or where a street or its bridge ends at it, and the lowest
 * of the rest. A bridge itself is no part of the streets, so what is under it isn't reached from it.
 */
export function outletsAt(
  graph: StreetGraph,
  banks: readonly (Bank | undefined)[],
  heights: ArrayLike<number>,
): Set<number> {
  const out = new Set<number>();
  for (const group of connected(graph, (node) => !!banks[node])) {
    const off = (node: number) => banks[node]!.off;
    const low = (node: number) => heights[node]! + 0.02 * off(node);
    const ends = (node: number) =>
      off(node) <= BESIDE_M || graph.banks.has(node) || graph.touching[node]!.length === 1;
    const beside = group.filter(ends);
    const along = group.filter((node) => !ends(node));
    beside.sort(
      (a, b) => Number(off(a) > BESIDE_M) - Number(off(b) > BESIDE_M) || off(a) - off(b) || a - b,
    );
    along.sort((a, b) => low(a) - low(b) || a - b);
    const chosen: Spot[] = [];
    const choose = (nodes: readonly number[], apart: number) => {
      for (const node of nodes) {
        const [x, y] = graph.spots[node]!;
        if (chosen.some((spot) => Math.hypot(spot[0] - x, spot[1] - y) < apart)) continue;
        chosen.push([x, y]);
        out.add(node);
      }
    };
    choose(beside, APART_M.beside);
    choose(along, APART_M.along);
  }
  return out;
}
