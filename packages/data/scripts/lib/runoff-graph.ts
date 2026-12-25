/**
 * A city's streets as what rainwater runs along (10-runoff.ts): the ones at ground level, joined
 * where they meet and cut into short pieces, so that the land is felt between their points too.
 */
import type { BBox, LngLat } from '@atlas/shared';
import type { AtlasFeature } from '../03-normalize';
import { inBbox, type localFrame } from './geo';
import { lines, width } from './road-geometry';

/** Meters east and north of the middle of the city. */
export type Spot = LngLat;
export type Frame = ReturnType<typeof localFrame>;

export type StreetPiece = {
  a: number;
  b: number;
  /** Meters: how long it is, and half how wide its street is drawn. */
  length: number;
  half: number;
};
export type StreetGraph = {
  at: LngLat[];
  spots: Spot[];
  /** Whether a node is a point of its street; the others only cut a long stretch. */
  own: boolean[];
  pieces: StreetPiece[];
  /** The pieces at each node. */
  touching: number[][];
  /** Where a bridge begins: at the top of the bank. */
  banks: Set<number>;
};

/** The longest piece, m: a height every 30 m has nothing to tell between closer points. */
const PIECE_M = 25;

const streets = new Set(['road_major', 'road_mid', 'road_minor']);
export const isStreet = ({ properties: p, geometry: g }: AtlasFeature) =>
  streets.has(p.class) && !p.region && (g.type === 'LineString' || g.type === 'MultiLineString');

export type OsmTags = Readonly<Record<string, unknown>>;
const onBridge = ({ bridge }: OsmTags) => !!bridge && bridge !== 'no';
/** Whether a street passes over the ground or under it. */
export const offGround = (tags: OsmTags) =>
  onBridge(tags) ||
  // A passage through a building is a street like any other.
  (!!tags.tunnel && tags.tunnel !== 'no' && tags.tunnel !== 'building_passage') ||
  !!Number(tags.layer ?? 0);

/** `tags` finds a feature's OSM tags, which hold more than the map keeps of them. */
export function streetGraph(
  features: readonly AtlasFeature[],
  tags: (feature: AtlasFeature) => OsmTags,
  frame: Frame,
  bounds: BBox,
): StreetGraph {
  const graph: StreetGraph = {
    at: [],
    spots: [],
    own: [],
    pieces: [],
    touching: [],
    banks: new Set(),
  };
  const add = (at: LngLat, own: boolean) => {
    graph.at.push(at);
    graph.spots.push(frame.toMeters(at));
    graph.own.push(own);
    return graph.touching.push([]) - 1;
  };
  // Streets that meet share a point exactly.
  const nodes = new Map<string, number>();
  const node = (at: LngLat) => {
    const key = at.join();
    let n = nodes.get(key);
    if (n === undefined) nodes.set(key, (n = add(at, true)));
    return n;
  };
  const ends: LngLat[] = [];
  for (const road of features.filter(isStreet)) {
    const all = lines(road).map((line) => line.map((p): LngLat => [p[0]!, p[1]!]));
    const itsTags = tags(road);
    if (offGround(itsTags)) {
      if (onBridge(itsTags)) ends.push(...all.flatMap((line) => [line[0]!, line.at(-1)!]));
      continue;
    }
    const half = width(road) / 2;
    for (const line of all)
      line.slice(1).forEach((to, i) => {
        const from = line[i]!;
        if (!inBbox(...from, bounds) || !inBbox(...to, bounds)) return;
        const [a, b] = [frame.toMeters(from), frame.toMeters(to)];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 0.01) return;
        const count = Math.ceil(length / PIECE_M);
        let last = node(from);
        for (let k = 1; k <= count; k++) {
          const t = k / count;
          const next =
            k === count
              ? node(to)
              : add([from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])], false);
          const piece = graph.pieces.push({ a: last, b: next, length: length / count, half }) - 1;
          graph.touching[last]!.push(piece);
          graph.touching[next]!.push(piece);
          last = next;
        }
      });
  }
  for (const end of ends) {
    const n = nodes.get(end.join());
    if (n !== undefined) graph.banks.add(n);
  }
  return graph;
}

export const otherEnd = ({ a, b }: StreetPiece, node: number) => (a === node ? b : a);

/** The nodes that hang together by streets, among those that are `in` it. */
export function connected(graph: StreetGraph, among: (node: number) => boolean): number[][] {
  const seen = new Uint8Array(graph.at.length);
  const groups: number[][] = [];
  graph.at.forEach((_, start) => {
    if (seen[start] || !among(start)) return;
    seen[start] = 1;
    const group = [start];
    for (const node of group)
      for (const piece of graph.touching[node]!) {
        const next = otherEnd(graph.pieces[piece]!, node);
        if (seen[next] || !among(next)) continue;
        seen[next] = 1;
        group.push(next);
      }
    groups.push(group);
  });
  return groups;
}

/**
 * Goes out from the `starts`, each at its own value, to every node they reach, the lowest first:
 * `on` is what a node comes to from its neighbor. Infinite where none of them gets to.
 */
export function spread(
  graph: StreetGraph,
  starts: Iterable<readonly [node: number, value: number]>,
  on: (value: number, piece: StreetPiece, to: number) => number,
): Float64Array {
  const values = new Float64Array(graph.at.length).fill(Infinity);
  const done = new Uint8Array(graph.at.length);
  // A heap, the lowest on top, and of two as low the one that comes first.
  const heap: [value: number, node: number][] = [];
  const under = (a: number, b: number) =>
    heap[a]![0] < heap[b]![0] || (heap[a]![0] === heap[b]![0] && heap[a]![1] < heap[b]![1]);
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b]!, heap[a]!]);
  const push = (value: number, node: number) => {
    values[node] = value;
    let i = heap.push([value, node]) - 1;
    for (let up; i > 0 && under(i, (up = (i - 1) >> 1)); i = up) swap(i, up);
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2])
          if (child < heap.length && under(child, least)) least = child;
        if (least === i) break;
        swap(i, least);
        i = least;
      }
    }
    return top;
  };
  for (const [node, value] of starts) push(value, node);
  while (heap.length) {
    const [value, node] = pop();
    if (done[node]) continue;
    done[node] = 1;
    for (const p of graph.touching[node]!) {
      const piece = graph.pieces[p]!;
      const to = otherEnd(piece, node);
      const next = on(value, piece, to);
      if (!done[to] && next < values[to]!) push(next, to);
    }
  }
  return values;
}
