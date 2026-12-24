/**
 * Which way rainwater runs along the streets (10-runoff.ts). The land is filled as if water rose
 * from where it can leave (Priority-Flood: Barnes, Lehman and Mulla, 2014,
 * https://doi.org/10.1016/j.cageo.2013.04.024), so that it runs out of every hollow at its lowest
 * edge, and each node drains to the neighbor that it falls to most steeply. Levels only ever fall
 * along the way, so nothing can run in a circle.
 */
import { connected, otherEnd, spread, type StreetGraph } from './runoff-graph';

/** Where the filled land would lie flat it falls by this much of the way, m per m. */
const LEAST_FALL = 2e-4;
/** On land as flat as the heights are rough, water is drawn to the nearest way out, m per m. */
const PULL = 1e-3;
/** A hollow deeper than this fills no street in a shower: the water leaves at its bottom, m. */
const DEEP_M = 2;

export type Drainage = {
  /** How high the filled land lies at each node, m. */
  levels: Float64Array;
  /** The node that each one drains to and the piece of street between them, -1 where it leaves. */
  next: Int32Array;
  by: Int32Array;
  /** Low land without any mapped water, where it leaves all the same. */
  dips: Set<number>;
};

export function drain(
  graph: StreetGraph,
  heights: ArrayLike<number>,
  outlets: ReadonlySet<number>,
): Drainage {
  const out = new Set(outlets);
  const dips = new Set<number>();
  const lowest = (nodes: readonly number[], height: ArrayLike<number>) =>
    nodes.reduce((low, node) => (height[node]! < height[low]! ? node : low));
  const leave = (node: number) => {
    out.add(node);
    dips.add(node);
  };
  // Streets that reach no water keep to themselves.
  for (const group of connected(graph, () => true))
    if (!group.some((node) => out.has(node))) leave(lowest(group, heights));

  const flood = () => {
    const away = spread(
      graph,
      [...out].map((node) => [node, 0]),
      (value, { length }) => value + length,
    );
    const land = away.map((m, node) => heights[node]! + PULL * m);
    const levels = spread(
      graph,
      [...out].map((node) => [node, land[node]!]),
      (value, { length }, to) => Math.max(land[to]!, value + LEAST_FALL * length),
    );
    return { land, levels };
  };
  let { land, levels } = flood();
  for (;;) {
    const deep = connected(graph, (node) => levels[node]! - land[node]! > 1e-3)
      .map((hollow) => lowest(hollow, land))
      .filter((node) => levels[node]! - land[node]! > DEEP_M);
    if (!deep.length) break;
    deep.forEach(leave);
    ({ land, levels } = flood());
  }

  const next = new Int32Array(graph.at.length).fill(-1);
  const by = new Int32Array(graph.at.length).fill(-1);
  graph.touching.forEach((pieces, node) => {
    if (out.has(node)) return;
    let steepest = 0;
    for (const p of pieces) {
      const piece = graph.pieces[p]!;
      const to = otherEnd(piece, node);
      const fall = (levels[node]! - levels[to]!) / piece.length;
      if (fall <= steepest) continue;
      steepest = fall;
      next[node] = to;
      by[node] = p;
    }
  });
  return { levels, next, by, dips };
}
