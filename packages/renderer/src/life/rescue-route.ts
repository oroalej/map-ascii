/**
 * Where a boat can go in the flooded streets (life/rescue-boat.ts): the middle of a street that is
 * deep enough under water, from one street into the next where they go on straight. Places are in
 * meters of the tile.
 */
import { LifeLine, type LifeGeometry } from './geometry';
import type { Point } from './occupancy';

export const CHANNEL = {
  /** A street is looked at this often along its middle, m. */
  step: 2,
  /** The narrowest street, half its width, m: a bus still gets past a boat that lies at the curb. */
  half: 2.9,
  /** The shortest stretch worth a boat, m, how much of it has to be in view, and the longest it goes. */
  least: 28,
  seen: 12,
  most: 110,
  /** Streets that meet go on straight if they turn by no more than this (cosine). */
  straight: 0.75,
  /** Its way is rounded over so many m to either side. */
  round: 3,
} as const;

/** One look at the middle of a street, and half its width there, m. */
export type Station = Point & { half: number };
/** The way a boat goes, a station every `CHANNEL.step` m, all of them under water. */
export type Channel = readonly Station[];
/** How long it is, m. */
export const lengthOf = (channel: Channel) => (channel.length - 1) * CHANNEL.step;

/** A stretch of one line that will do, and whether it goes on past either end of that line. */
type Run = { stations: Station[]; ends: [start: string | undefined, end: string | undefined] };

export type Waters = {
  /** Whether the street is deep enough there, and as deep as it has to be somewhere on the way; and
   * whether the boat has room, lying that way. */
  floats: (at: Point) => boolean;
  deep: (at: Point) => boolean;
  fits: (at: Point, heading: Point) => boolean;
  /** Whether a place is on the screen, or near enough to it to bother. */
  seen: (at: Point) => boolean;
  near: (at: Point) => boolean;
};

const keyOf = (coords: Float32Array, v: number) =>
  `${Math.round(coords[v * 2]!)},${Math.round(coords[v * 2 + 1]!)}`;
const heads = (from: Point, to: Point): Point => {
  const far = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: (to.x - from.x) / far, y: (to.y - from.y) / far };
};

/**
 * The stretches under water of all the smaller streets: big ones are left to the traffic, and so are
 * one-way ones, where everybody drives in the middle and nobody gets past a boat.
 */
function runsOf(
  { kinds, starts, coords, widths, oneway, navigationOnly }: LifeGeometry,
  perMeter: number,
  { floats, near }: Waters,
): Run[] {
  const runs: Run[] = [];
  for (let line = 0; line < kinds.length; line++) {
    const kind = kinds[line]!,
      half = widths[line]! / 2;
    if (kind !== LifeLine.roadMid && kind !== LifeLine.roadMinor) continue;
    if (half < CHANNEL.half || oneway?.[line] || navigationOnly?.[line]) continue;
    const [first, last] = [starts[line]!, starts[line + 1]! - 1];
    let run: Run | undefined;
    // How far it still is to the next look, along the segment that begins here.
    let ahead = 0;
    const look = (x: number, y: number) => {
      const at = { x, y, half };
      if (!near(at) || !floats(at)) {
        run = undefined;
        return false;
      }
      if (!run) runs.push((run = { stations: [], ends: [undefined, undefined] }));
      run.stations.push(at);
      return true;
    };
    for (let v = first; v < last; v++) {
      const [ax, ay] = [coords[v * 2]! / perMeter, coords[v * 2 + 1]! / perMeter];
      const [dx, dy] = [coords[v * 2 + 2]! / perMeter - ax, coords[v * 2 + 3]! / perMeter - ay];
      const long = Math.hypot(dx, dy);
      for (; ahead < long; ahead += CHANNEL.step) {
        const under = look(ax + (dx * ahead) / long, ay + (dy * ahead) / long);
        if (under && v === first && !ahead) run!.ends[0] = keyOf(coords, first);
      }
      ahead -= long;
    }
    // The last look may be a little short of the line's end.
    if (run) run.ends[1] = keyOf(coords, last);
  }
  return runs.filter(({ stations }) => stations.length > 1);
}

/** Goes on from the last station of a way into the run that lies straight ahead, if one does. */
function onward(way: Station[], from: string | undefined, runs: Set<Run>): string | undefined {
  if (!from) return;
  const at = way.at(-1)!,
    was = heads(way.at(-2)!, at);
  let best: { run: Run; back: boolean; turn: number } | undefined;
  for (const run of runs)
    for (const back of [false, true]) {
      if (run.ends[+back] !== from) continue;
      const [a, b] = back ? [run.stations.at(-1)!, run.stations.at(-2)!] : run.stations;
      const to = heads(a!, b!),
        turn = was.x * to.x + was.y * to.y;
      if (turn >= (best?.turn ?? CHANNEL.straight)) best = { run, back, turn };
    }
  if (!best) return;
  const { run, back } = best;
  runs.delete(run);
  const next = back ? [...run.stations].reverse() : run.stations;
  // Where the two meet both of them have looked.
  way.push(...next.slice(1));
  return run.ends[+!back];
}

/** The same way with its corners rounded and its stations evenly apart. */
function rounded(way: readonly Station[]): Station[] {
  const smooth = way.map((at, i) => {
    const reach = Math.min(i, way.length - 1 - i, Math.round(CHANNEL.round / CHANNEL.step));
    const near = way.slice(i - reach, i + reach + 1);
    const mean = (of: 'x' | 'y') => near.reduce((sum, p) => sum + p[of], 0) / near.length;
    return { x: mean('x'), y: mean('y'), half: Math.min(...near.map(({ half }) => half)) };
  });
  const even: Station[] = [smooth[0]!];
  let gone = 0;
  for (let i = 1; i < smooth.length; i++) {
    const [a, b] = [smooth[i - 1]!, smooth[i]!];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    for (let next = even.length * CHANNEL.step; next <= gone + long; next += CHANNEL.step) {
      const t = (next - gone) / long;
      even.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, half: a.half });
    }
    gone += long;
  }
  return even;
}

/** Parts a way where something is in it, and where it is too long to go on. */
function parted(way: readonly Station[], { fits, seen }: Waters): Station[][] {
  const parts: Station[][] = [[]];
  way.forEach((at, i) => {
    const heading = heads(way[Math.max(0, i - 1)]!, way[Math.min(way.length - 1, i + 1)]!);
    if (fits(at, heading)) parts.at(-1)!.push(at);
    else parts.push([]);
  });
  const most = CHANNEL.most / CHANNEL.step;
  return parts.map((part) => {
    if (part.length <= most) return part;
    // The piece of it that shows most of itself starts before the first station in view.
    const first = Math.max(0, part.findIndex(seen) - most / 4);
    const from = Math.min(Math.round(first), part.length - Math.round(most));
    return part.slice(from, from + Math.round(most));
  });
}

/** The best way for a boat in a tile: the one with most of itself on the screen. */
export function channelIn(
  geo: LifeGeometry,
  perMeter: number,
  waters: Waters,
): Channel | undefined {
  const runs = new Set(
    runsOf(geo, perMeter, waters).sort((a, b) => b.stations.length - a.stations.length),
  );
  let best: { channel: Channel; seen: number } | undefined;
  for (const run of runs) {
    runs.delete(run);
    const way = [...run.stations];
    for (let from = run.ends[1]; from;) from = onward(way, from, runs);
    way.reverse();
    for (let from = run.ends[0]; from;) from = onward(way, from, runs);
    if (way.length * CHANNEL.step < CHANNEL.least || !way.some(waters.deep)) continue;
    const seenOf = (some: Channel) => some.filter(waters.seen).length * CHANNEL.step;
    // To look for whatever is in the way takes long: only where it could turn out better.
    const wants = () => Math.max(CHANNEL.seen, (best?.seen ?? 0) + 1);
    if (Math.min(CHANNEL.most, seenOf(way)) < wants()) continue;
    for (const channel of parted(rounded(way), waters)) {
      if (channel.length < 2 || lengthOf(channel) < CHANNEL.least) continue;
      if (!channel.some(waters.deep)) continue;
      const seen = seenOf(channel);
      if (seen >= wants()) best = { channel, seen };
    }
  }
  return best?.channel;
}

/** Where it is so far along a way, m, half the width of the street there, and which way that runs. */
export function placeOn(channel: Channel, far: number): Station & { heading: Point } {
  const at = Math.min(channel.length - 1, Math.max(0, far / CHANNEL.step));
  const i = Math.min(channel.length - 2, Math.floor(at)),
    t = at - i;
  const [a, b] = [channel[i]!, channel[i + 1]!];
  // It turns all along a bend: whoever keeps to one side would be thrown aside at every station.
  const runs = (i: number) =>
    heads(channel[Math.max(0, i - 1)]!, channel[Math.min(channel.length - 1, i + 1)]!);
  const [from, to] = [runs(i), runs(i + 1)];
  const by = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    half: Math.min(a.half, b.half),
    heading: heads({ x: 0, y: 0 }, by),
  };
}
