/**
 * How a machine goes over a large field (tilled/lands.ts, open/harvest.ts): the field is cut into strips
 * as wide as what the machine does at once, and it goes up one and down the next, with a bend on the
 * edge between them. All of it is laid out along the strips and across them, from the field's middle.
 */
import type { Box, Spot } from '../fields/land';
import { bend, Way, type Pose } from '../fields/way';
import { mod } from '../math';

export type Gauge = {
  /** How wide a strip is, m, how much of the field's edge is left to turn on, and how long a strip is at least. */
  strip: number;
  headland: number;
  least: number;
  /** How wide a bend the machine takes, m, and how far behind its middle it works: ahead of it if that is less than nothing. */
  round: number;
  tool: number;
};
export type Strip = { v: number; from: number; to: number };
export type Land = {
  strips: Strip[];
  /** The line over all of them, with its turns, and how far along it each starts, m. */
  way: Way;
  starts: number[];
};
export type Lanes = {
  /** The middle of the field on the ground, m, and its corners and the box round them from there. */
  origin: Spot;
  corners: Spot[];
  box: Box;
  /** One meter along its strips and one across them, m east and south. */
  along: Spot;
  across: Spot;
  /** Where its strips begin across it. */
  first: number;
  strips: Strip[];
};

/** Where a line across the ring at `v` goes in and out of it, the longest piece there is. */
function chord(ring: readonly Spot[], v: number): [number, number] | undefined {
  const cuts: number[] = [];
  ring.forEach(([bu, bv], i) => {
    const [au, av] = ring[mod(i - 1, ring.length)]!;
    if (av > v !== bv > v) cuts.push(au + ((bu - au) * (v - av)) / (bv - av));
  });
  cuts.sort((a, b) => a - b);
  let best: [number, number] | undefined;
  for (let i = 0; i + 1 < cuts.length; i += 2)
    if (!best || cuts[i + 1]! - cuts[i]! > best[1] - best[0]) best = [cuts[i]!, cuts[i + 1]!];
  return best;
}

export function layLanes(ring: readonly Spot[], bearing: number, gauge: Gauge): Lanes {
  const [xs, ys] = [0, 1].map((axis) => ring.map((at) => at[axis]!)) as [number[], number[]];
  const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const origin: Spot = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const corners = ring.map(([x, y]): Spot => [x - origin[0], y - origin[1]]);
  const [cos, sin] = [Math.cos(bearing), Math.sin(bearing)];
  const turned = corners.map(([x, y]): Spot => [x * cos + y * sin, y * cos - x * sin]);
  const vs = turned.map(([, v]) => v);
  const [first, last] = [Math.min(...vs), Math.max(...vs)];
  // The longest run of strips side by side: the shaders count on it that none is missing between two.
  let strips: Strip[] = [],
    run: Strip[] = [];
  for (let k = 0; first + k * gauge.strip < last; k++) {
    const v = first + (k + 0.5) * gauge.strip;
    // As far as the edge leaves room beside it as well, or it would turn in the hedge.
    const cuts = [-2, -1, 0, 1, 2].map((by) => chord(turned, v + by * gauge.round));
    const from = Math.max(...cuts.map((cut) => (cut ? cut[0] + gauge.headland : Infinity)));
    const to = Math.min(...cuts.map((cut) => (cut ? cut[1] - gauge.headland : -Infinity)));
    if (to - from > gauge.least) run.push({ v, from, to });
    else run = [];
    if (run.length > strips.length) strips = run;
  }
  return {
    ...{ origin, corners, along: [cos, sin], across: [-sin, cos], first, strips },
    box: [box[0] - origin[0], box[1] - origin[1], box[2] - origin[0], box[3] - origin[1]],
  };
}

/** From where to where the machine's middle goes on the `k`th strip of a land: until all of it is done. */
export const runOf = ({ from, to }: Strip, k: number, { tool }: Gauge) =>
  k & 1 ? { from: to, to: from - tool } : { from, to: to + tool };

/** Up one strip and down the next. */
export function landOf(strips: Strip[], gauge: Gauge): Land {
  const spots: Spot[] = [];
  const starts: number[] = [];
  let far = 0;
  const add = (more: readonly Spot[]) => {
    for (const at of more) {
      const last = spots.at(-1);
      const step = last ? Math.hypot(at[0] - last[0], at[1] - last[1]) : 0;
      if (last && step < 1e-6) continue;
      far += step;
      spots.push(at);
    }
  };
  let end: Pose | undefined;
  strips.forEach((strip, k) => {
    const { from, to } = runOf(strip, k, gauge);
    const way: Spot = [Math.sign(to - from), 0];
    const start: Pose = { at: [from, strip.v], way };
    if (end) add(bend(end, start, gauge.round).spots);
    else add([start.at]);
    starts.push(far);
    end = { at: [to, strip.v], way };
    add([end.at]);
  });
  return { strips, way: new Way(spots), starts };
}

/** How far a land is: so many of its strips are done, and of the next one all behind `front` along it. */
export type Done = {
  done: number;
  front: number;
  /** Which way along the strip its machine goes. */
  dir: 1 | -1;
  /** Whether what it does it does there: not while it turns. */
  works: boolean;
};
/** Once its machine has gone so many m of its way. */
export function doneAt({ starts, strips }: Land, gone: number, gauge: Gauge): Done {
  // The strip it is on, or has just left.
  let k = starts.length - 1;
  while (k > 0 && starts[k]! > gone) k--;
  const { from, to } = runOf(strips[k]!, k, gauge);
  const dir = to > from ? 1 : -1;
  const into = gone - starts[k]!;
  if (into < Math.abs(to - from) - 1e-6)
    return { done: k, front: from + dir * (into - gauge.tool), dir, works: into >= gauge.tool };
  const next = strips[Math.min(k + 1, strips.length - 1)]!;
  return { done: k + 1, front: next[dir > 0 ? 'to' : 'from'], dir: -dir as 1 | -1, works: false };
}
/** What the shaders read of a land (shaders/grounds/lanes.ts): its first strip, how many it has, how many of them are done, and how far the next is, m. */
export const landUniform = ({ first }: Lanes, land: Land | undefined, { done, front }: Pick<Done, 'done' | 'front'>, { strip }: Gauge) =>
  [land?.strips.length ? Math.round((land.strips[0]!.v - first) / strip - 0.5) : 0, land?.strips.length ?? 0, done, front]; // prettier-ignore

/** Where somebody is so far along a way, and which way they face. */
export function poseAt(way: Way, far: number): Pose {
  const [a, b] = [way.spot(far - 0.4), way.spot(far + 0.4)];
  const norm = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { at: way.spot(far), way: [(b[0] - a[0]) / norm, (b[1] - a[1]) / norm] };
}
/** A place in the field's own coordinates as one on the ground, m. */
export const onGround = ({ origin, along, across }: Pick<Lanes, 'origin' | 'along' | 'across'>, [u, v]: Spot): Spot => [
  origin[0] + u * along[0] + v * across[0],
  origin[1] + u * along[1] + v * across[1],
]; // prettier-ignore
/** And a way in it as one there. */
export const wayOn = ({ along, across }: Pick<Lanes, 'along' | 'across'>, [u, v]: Spot): Spot => [u * along[0] + v * across[0], u * along[1] + v * across[1]]; // prettier-ignore
