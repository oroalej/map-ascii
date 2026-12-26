/**
 * How tractors go over a large field (SPEC.md §4 "Red fields"): it is cut into as many lands as there
 * are of them, each land into strips as wide as what they pull, and they go up one strip and down the
 * next. The first plows, the second harrows what was plowed, the third plants, and when all are done
 * each goes on to the next land. Where they are is a sum over the clock, and the ground is drawn from
 * the same one (shader.ts), so a furrow always ends at its tractor.
 */
import { TILLED, type TilledField, type TilledStage } from '@atlas/shared';
import { clamp, mod } from '../../math';
import type { Box, Spot } from '../../fields/land';
import { bend, Way, type Pose } from '../../fields/way';

export const TILL = {
  /** How wide a strip is, m, and how much of the field's edge is left to turn on. */
  strip: 3.2,
  headland: 12,
  /** How wide a bend a tractor takes, m, how far behind its middle what it pulls works, and how fast it goes, m/s. */
  round: 4.6,
  tool: 3.3,
  speed: 2.1,
  /** From one land to the next: how fast, m/s. */
  moves: 3,
  /** When somebody is out there, minutes past midnight. */
  hours: [5.5 * 60, 18.5 * 60],
} as const;
const LANDS = TILLED.length;
const DAY = 86400;

export type Strip = { v: number; from: number; to: number };
export type Land = {
  strips: Strip[];
  /** The line over all of them, with its turns, and how far along it each starts, m. */
  way: Way;
  starts: number[];
};
export type LaidField = {
  field: TilledField;
  /** Its middle on the ground, m, and its corners and the box round them from there. */
  origin: Spot;
  corners: Spot[];
  box: Box;
  /** One meter along its strips and one across them, m east and south. */
  along: Spot;
  across: Spot;
  /** Where its strips begin across it, and its lands: none where nobody works. */
  first: number;
  lands: Land[];
  /** From the end of each land to the start of the next, and how long the tractors take for a land with that, s. */
  moves: Way[];
  seconds: number;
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

/** Up one strip and down the next: `far` is which way it goes along the first. */
function landOf(strips: Strip[]): Land {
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
    const { from, to } = runOf(strip, k);
    const way: Spot = [Math.sign(to - from), 0];
    const start: Pose = { at: [from, strip.v], way };
    if (end) add(bend(end, start, TILL.round).spots);
    else add([start.at]);
    starts.push(far);
    end = { at: [to, strip.v], way };
    add([end.at]);
  });
  return { strips, way: new Way(spots), starts };
}
/** From where to where the tractor's middle goes on the `k`th strip of a land: on until its tool is through, too. */
const runOf = ({ from, to }: Strip, k: number) =>
  k & 1 ? { from: to, to: from - TILL.tool } : { from, to: to + TILL.tool };

export function layField(field: TilledField, meters: (at: Spot) => Spot): LaidField {
  const ring = field.ring.map(meters);
  const [xs, ys] = [0, 1].map((axis) => ring.map((at) => at[axis]!)) as [number[], number[]];
  const box0: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const origin: Spot = [(box0[0] + box0[2]) / 2, (box0[1] + box0[3]) / 2];
  const corners = ring.map(([x, y]): Spot => [x - origin[0], y - origin[1]]);
  const [cos, sin] = [Math.cos(field.way), Math.sin(field.way)];
  const turned = corners.map(([x, y]): Spot => [x * cos + y * sin, y * cos - x * sin]);
  const vs = turned.map(([, v]) => v);
  const first = Math.min(...vs);
  const laid: LaidField = {
    ...{ field, origin, corners, along: [cos, sin], across: [-sin, cos], first },
    box: [box0[0] - origin[0], box0[1] - origin[1], box0[2] - origin[0], box0[3] - origin[1]],
    ...{ lands: [], moves: [], seconds: Infinity },
  };
  if (!field.worked) return laid;
  const all: (Strip | undefined)[] = [];
  for (let k = 0; first + k * TILL.strip < Math.max(...vs); k++) {
    const v = first + (k + 0.5) * TILL.strip;
    // As far as the edge leaves room beside it as well, or it would turn in the hedge.
    const cuts = [-TILL.round, 0, TILL.round].map((aside) => chord(turned, v + aside));
    const [from, to] = cuts.reduce(
      ([low, high], cut) => cut ? [Math.max(low, cut[0] + TILL.headland), Math.min(high, cut[1] - TILL.headland)] : [0, 0], // prettier-ignore
      [-Infinity, Infinity] as [number, number],
    );
    all.push(to - from > 30 ? { v, from, to } : undefined);
  }
  const strips = all.filter((one) => one !== undefined);
  const each = Math.ceil(strips.length / LANDS);
  if (each < 2) return laid;
  const lands = Array.from({ length: LANDS }, (_, i) => landOf(strips.slice(i * each, (i + 1) * each))); // prettier-ignore
  const moves = lands.map((land, i) => {
    const next = lands[(i + 1) % LANDS]!;
    const last = land.strips.length - 1;
    const out = runOf(land.strips[last]!, last),
      into = runOf(next.strips[0]!, 0);
    return bend(
      { at: [out.to, land.strips[last]!.v], way: [Math.sign(out.to - out.from), 0] },
      { at: [into.from, next.strips[0]!.v], way: [Math.sign(into.to - into.from), 0] },
      TILL.round,
    );
  });
  const seconds = Math.ceil(Math.max(...lands.map(({ way }) => way.length)) / TILL.speed) + movesFor(moves); // prettier-ignore
  return { ...laid, lands, moves, seconds };
}
/** So long all of them have to get to their next land, s. */
const movesFor = (moves: readonly Way[]) =>
  Math.ceil(Math.max(...moves.map(({ length }) => length)) / TILL.moves) + 4;

/**
 * The clock the work goes by, s, which stands still from the evening to the morning: `time` is shared
 * real seconds and `midnight` when the day began, or none where the visitor has picked an hour.
 */
export function tillClock(time: number, minutes: number, midnight?: number): number {
  const [from, to] = TILL.hours;
  const day = (to - from) * 60;
  if (midnight === undefined)
    return minutes >= from && minutes < to ? time : Math.floor(time / DAY) * day;
  return Math.floor(midnight / DAY) * day + clamp(time - midnight - from * 60, 0, day);
}
export const atWork = (minutes: number) => minutes >= TILL.hours[0] && minutes < TILL.hours[1];

/** What a land looks like: so many of its strips are done, and of the next one all behind `front` along it. */
export type Tilth = {
  before: TilledStage;
  after: TilledStage;
  done: number;
  front: number;
  /** Which way along the strip its tractor goes. */
  dir: 1 | -1;
};
export type Tractor = {
  /** What it pulls. */
  does: TilledStage;
  at: Spot;
  way: Spot;
  /** Whether what it pulls is in the ground, how fast it goes, m/s, and how far it has gone since the morning of time, m. */
  works: boolean;
  speed: number;
  along: number;
};

/** Which land each stage's tractor is on in a round, and what was done to a land before. */
const landIn = (round: number, stage: number) => mod(2 * stage + round, LANDS);
const stageIn = (round: number, land: number) => mod(round + 2 * land, LANDS);

/** How far everybody is at a moment of the field's clock, s. */
export function tillageAt(
  laid: LaidField,
  clock: number,
): { tilths: Tilth[]; tractors: Tractor[] } {
  const { lands, moves, seconds, field } = laid;
  if (!lands.length)
    return { tilths: [{ before: field.lies, after: field.lies, done: 0, front: 0, dir: 1 }], tractors: [] }; // prettier-ignore
  const round = Math.floor(clock / seconds);
  const since = clock - round * seconds;
  const moving = movesFor(moves);
  const tilths: Tilth[] = [];
  const tractors: Tractor[] = [];
  for (let stage = 0; stage < LANDS; stage++) {
    const j = landIn(round, stage);
    const { way, starts, strips } = lands[j]!;
    const speed = way.length / (seconds - moving);
    const gone = Math.min(since * speed, way.length);
    // The strip it is on, or has just left.
    let k = starts.length - 1;
    while (k > 0 && starts[k]! > gone) k--;
    const { from, to } = runOf(strips[k]!, k);
    const dir = to > from ? 1 : -1;
    const into = gone - starts[k]!;
    const long = Math.abs(to - from);
    const over = into >= long - 1e-6;
    tilths[j] = {
      before: TILLED[stageIn(round - 1, j)]!,
      after: TILLED[stage]!,
      done: over ? k + 1 : k,
      front: over ? strips[Math.min(k + 1, strips.length - 1)]![dir > 0 ? 'to' : 'from'] : from + dir * (into - TILL.tool), // prettier-ignore
      dir: over ? (-dir as 1 | -1) : dir,
    };
    const left = since - (seconds - moving);
    const move = moves[j]!;
    const [on, far, pace] = left > 0 ? [move, Math.min(move.length, left * TILL.moves), left * TILL.moves < move.length ? TILL.moves : 0] : [way, gone, speed]; // prettier-ignore
    const at = on.spot(far);
    const [a, b] = [on.spot(far - 0.4), on.spot(far + 0.4)];
    const norm = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    tractors.push({
      ...{ does: TILLED[stage]!, at, way: [(b[0] - a[0]) / norm, (b[1] - a[1]) / norm] },
      ...{ works: left <= 0 && into >= TILL.tool && !over, speed: pace },
      along: round * (way.length + move.length) + (left > 0 ? way.length : 0) + far,
    });
  }
  return { tilths, tractors };
}

/** A place in the field's own coordinates as one on the ground, m. */
export const onGround = ({ origin, along, across }: LaidField, [u, v]: Spot): Spot => [
  origin[0] + u * along[0] + v * across[0],
  origin[1] + u * along[1] + v * across[1],
];
