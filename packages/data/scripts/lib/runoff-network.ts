/**
 * The streams that a city's streets make of its rain (10-runoff.ts): how much ground drains through
 * each piece of a street, and the pieces that enough of it does as lines from one confluence to the
 * next (`RunoffNetwork`).
 */
import type { LngLat, RunoffMouth, RunoffStream } from '@atlas/shared';
import { simplifyLine } from './geo';
import type { Drainage } from './runoff-flood';
import type { StreetGraph } from './runoff-graph';
import type { Ground } from './runoff-ground';
import type { Pour } from './runoff-mouths';

/** The least ground that a street has to drain to be drawn with water in it, ha. */
export const LEAST_HA = 0.3;

/** Where no stream crosses the ridge of a street, all of it falls to one end if it falls like this,
 * m per m; or else the water parts in the middle. */
const RIDGE_FALL = 2e-3;
/** A stream is cut in two where it falls this many times as steeply as before, or as gently, for as
 * long as this on both sides, m. Under this slope, per mille, the heights can't tell. */
const KNEE = { times: 2, along: 40, flat: 5 };
/** Lines may leave the middle of their street by this much, m. */
const LOOSE_M = 0.5;

/** Hectares that drain into each node, and out of it over the piece that it drains by. */
export function gather(graph: StreetGraph, { levels, next, by }: Drainage, ground: Ground) {
  const into = new Float64Array(graph.at.length);
  graph.pieces.forEach(({ a, b, length }, piece) => {
    if (by[a] === piece || by[b] === piece) return;
    const [toA, toB] = [ground.a[piece]!, ground.b[piece]!];
    const fall = (levels[a]! - levels[b]!) / length;
    into[a]! += fall < -RIDGE_FALL ? toA + toB : fall > RIDGE_FALL ? 0 : toA;
    into[b]! += fall > RIDGE_FALL ? toA + toB : fall < -RIDGE_FALL ? 0 : toB;
  });
  const outOf = new Float64Array(graph.at.length);
  const downhill = Array.from(levels.keys()).sort((a, b) => levels[b]! - levels[a]! || a - b);
  for (const node of downhill) {
    if (next[node]! < 0) continue;
    outOf[node] = into[node]! + ground.a[by[node]!]! + ground.b[by[node]!]!;
    into[next[node]!]! += outOf[node];
  }
  return { into, outOf };
}

/** Which of a way's nodes it is cut at for its slope: the ends, and the knees between them. */
export function knees(along: readonly number[], heights: readonly number[]): number[] {
  const last = along.length - 1;
  const fall = (a: number, b: number) => (heights[a]! - heights[b]!) / (along[b]! - along[a]!);
  // Everywhere that it bends, however little, but never right after an end or another.
  const bends = (from: number, to: number): number[] => {
    let [bend, most] = [-1, 0];
    for (let i = from + 1; i < to; i++) {
      const before = along[i]! - along[from]!;
      if (before < KNEE.along || along[to]! - along[i]! < KNEE.along) continue;
      const off = Math.abs(heights[from]! - fall(from, to) * before - heights[i]!);
      if (off > most) [bend, most] = [i, off];
    }
    return bend < 0 ? [] : [...bends(from, bend), bend, ...bends(bend, to)];
  };
  const cuts = [0, ...bends(0, last), last];
  // Then without the ones that make too little of a difference, the least of them first.
  const slope = (a: number, b: number) => Math.max(KNEE.flat / 1000, fall(a, b));
  for (;;) {
    const turns = cuts.slice(1, -1).map((cut, i) => {
      const [above, below] = [slope(cuts[i]!, cut), slope(cut, cuts[i + 2]!)];
      return Math.max(above, below) / Math.min(above, below);
    });
    const least = turns.indexOf(Math.min(...turns));
    if (least < 0 || turns[least]! > KNEE.times) return cuts;
    cuts.splice(least + 1, 1);
  }
}

export function streamsOf(
  graph: StreetGraph,
  drainage: Drainage,
  ground: Ground,
  {
    heights,
    pour,
    shown = () => true,
  }: {
    heights: ArrayLike<number>;
    /** How the water leaves the streets at a node. */
    pour: (node: number) => Pour;
    /** Whether the map shows a place; the land goes on where it doesn't. */
    shown?: (at: LngLat) => boolean;
  },
): { streams: RunoffStream[]; mouths: RunoffMouth[] } {
  const { next, by } = drainage;
  const { into, outOf } = gather(graph, drainage, ground);
  const runs = (node: number) => next[node]! >= 0 && outOf[node]! >= LEAST_HA;
  const joining = new Int32Array(graph.at.length);
  next.forEach((to, node) => {
    if (runs(node)) joining[to]!++;
  });
  const seen = graph.at.map(shown);

  const streams: RunoffStream[] = [];
  const ways: number[][] = [];
  const startingAt = new Map<number, number>();
  const half = (node: number) => graph.pieces[by[node]!]!.half;
  const add = (way: number[]) => {
    const [start, end] = [way[0]!, way.at(-1)!];
    const length = way.slice(0, -1).reduce((sum, node) => sum + graph.pieces[by[node]!]!.length, 0);
    const fall = (heights[start]! - heights[end]!) / length;
    const line = way.filter((node) => graph.own[node] || node === start || node === end);
    startingAt.set(start, streams.length);
    ways.push(way);
    streams.push({
      line: simplifyLine(
        line.map((node) => graph.at[node]!),
        LOOSE_M,
      ),
      area: [into[start]!, outOf[way.at(-2)!]!],
      slope: Math.round(1000 * Math.min(1, Math.max(0, fall))),
      half: half(start),
    });
  };
  graph.at.forEach((_, start) => {
    if (!runs(start) || joining[start] === 1) return;
    // On to where another joins, or it leaves; cut where the street gets wider or steeper.
    let way = [start];
    const end = () => {
      if (way.length > 1) {
        const along = [0];
        way.slice(1).forEach((_, i) => along.push(along[i]! + graph.pieces[by[way[i]!]!]!.length));
        const cuts = knees(
          along,
          way.map((node) => heights[node]!),
        );
        cuts.slice(1).forEach((to, i) => add(way.slice(cuts[i], to + 1)));
      }
    };
    for (let node = start; ;) {
      const to = next[node]!;
      if (seen[node] && seen[to]) way.push(to);
      else {
        end();
        way = [to];
      }
      if (next[to]! < 0 || joining[to] !== 1) break;
      if (half(to) !== half(node)) {
        end();
        way = [to];
      }
      node = to;
    }
    end();
  });

  const mouths = new Map<number, RunoffMouth>();
  streams.forEach((stream, i) => {
    const way = ways[i]!;
    const end = way.at(-1)!;
    if (next[end]! >= 0) {
      const on = startingAt.get(end);
      // It may run off the map.
      if (on !== undefined) stream.next = on;
      return;
    }
    const mouth = mouths.get(end);
    if (mouth && streams[mouth.from]!.area[1] >= stream.area[1]) return;
    mouths.set(end, { ...pour(end), from: i, area: into[end]! });
  });
  return { streams, mouths: [...mouths.values()] };
}
