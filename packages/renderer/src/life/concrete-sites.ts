/**
 * Where a street of concrete is rebuilt (SPEC.md §4 "Street works"), one half of it at a time. As with
 * the repair crews (road-repair-sites.ts), each of the finest tiles decides alone, from the day and
 * its own place. A stretch takes a month here, and the crew goes on where it ended: whoever comes back
 * a month later finds new slabs there, and the next stretch closed.
 */
import { tileToLngLat } from '@atlas/shared';
import { spotIn, type Place } from './crew-look';
import { narrowFits, type Narrow } from './narrows';
import { sample } from './random';
import {
  digsOn,
  inTheWay,
  lineOf,
  pointAt,
  REPAIR_SITES,
  seedOf,
  straightAt,
  stretchesIn,
  type KeptClear,
} from './road-repair-sites';
import type { TileLife } from './simulate';

export const CONCRETE_SITES = {
  /** How long a slab is, m, and how many of them are poured in one go. */
  slab: 4.5,
  slabs: 4,
  /** How much more is fenced off before and after them, m: there the mixer stands. */
  ends: [2.6, 4.6],
  /** For so many days one half is closed: a round of both is as long as those of the repairs. */
  half: REPAIR_SITES.round / 2,
  /** Nobody rebuilds a stretch again before so many rounds: until then a tile with few rests. */
  rests: 6,
} as const;
/** All the slabs of one half, m; what is fenced off for them, and how far its middle is off theirs. */
export const POUR = CONCRETE_SITES.slab * CONCRETE_SITES.slabs;
const [BEFORE, AFTER] = CONCRETE_SITES.ends;
export const FENCED = POUR + BEFORE + AFTER;
export const SHIFTED = (AFTER - BEFORE) / 2;
/** Room for either half's. */
const LONG = FENCED + 2 * SHIFTED;

/** The middle of a stretch, tile units, and its way as the first half's lane goes, with that on its right. */
export type Stretch = Place & {
  seed: number;
  /** The street's width, m, and which of the tile's lines it is on. */
  width: number;
  line: number;
};
/** One half of it: seen the way its own lane goes. */
export const halfOf = ({ hx, hy, ...stretch }: Stretch, half: 0 | 1): Stretch =>
  half ? { ...stretch, hx: -hx, hy: -hy } : { ...stretch, hx, hy };

/** What of the street its half takes from the traffic (narrows.ts), as `REPAIR_SITES` has it. */
export const narrowAt = (life: TileLife, half: Stretch, id = ''): Narrow => ({
  id,
  at: tileToLngLat(life.tile, spotIn(half, life, [SHIFTED, 0])),
  heading: [half.hx, half.hy],
  length: FENCED,
  across: [REPAIR_SITES.inner, half.width / 2 + REPAIR_SITES.beyond],
});

const found = new WeakMap<TileLife['geo'], readonly Stretch[]>();
/** Every stretch of a tile, along one street after the other, once it has been looked round. */
export const stretchesOf = ({ geo }: TileLife) => found.get(geo);
/**
 * Finds them. Like the repair crews' places, it goes by the tile alone, and takes a breath now and
 * then; where no street is of concrete there is nothing to look for.
 */
export function* lookForSlabs(life: TileLife): Generator<void, void, void> {
  if (found.has(life.geo)) return;
  const out: Stretch[] = [];
  if (life.geo.concreteLineIds?.length)
    for (const { line, places } of yield* stretchesIn(life, true, LONG)) {
      const road = lineOf(life, line),
        width = life.geo.widths[line]!;
      let last = -Infinity;
      const both = new Map<number, number>();
      for (const { at } of places) both.set(at, (both.get(at) ?? 0) + 1);
      for (const [at, sides] of both) {
        if (sides < 2 || at - last < POUR) continue;
        const { x: hx, y: hy } = straightAt(road, at, LONG / 2, life.perMeter)!;
        const p = pointAt(road, at);
        const seed = seedOf(`slabs/${Math.round(p.x)}/${Math.round(p.y)}/${life.geo.lineIds![line]}`); // prettier-ignore
        const stretch = { ...p, hx, hy, width, line, seed };
        yield;
        if (!([0, 1] as const).every((half) => narrowFits(life, narrowAt(life, halfOf(stretch, half))))) continue; // prettier-ignore
        last = at;
        out.push(stretch);
      }
    }
  found.set(life.geo, out);
}

/** What says where they are at work; `share` of the tiles that have such streets. */
export type SlabRules = { share: number; kept: KeptClear };
/** Which stretch is rebuilt, which half of it is closed, and for how many days it has been. */
export type SlabJob = { stretch: Stretch; half: 0 | 1; day: number; round: number };

const mod = (a: number, b: number) => ((a % b) + b) % b;
/** The rounds of a tile don't all begin on the same day. */
const phaseOf = ({ tile: { x, y } }: TileLife) =>
  Math.floor(sample(seedOf(`slabs/${x}/${y}`), 0, 1) * REPAIR_SITES.round);

/** The stretch that is due in a round, if any. */
function dueIn(life: TileLife, round: number, share: number) {
  const all = stretchesOf(life);
  if (!all?.length || !digsOn(life.tile, round, share)) return;
  return all[mod(round, Math.max(CONCRETE_SITES.rests, all.length))];
}

/** What is going on in a tile on a day. */
export function slabJob(life: TileLife, today: number, { share, kept }: SlabRules) {
  const since = today + phaseOf(life),
    round = Math.floor(since / REPAIR_SITES.round),
    day = mod(since, REPAIR_SITES.round);
  const stretch = dueIn(life, round, share);
  if (!stretch || inTheWay(life, kept, LONG)(stretch)) return;
  const half = day < CONCRETE_SITES.half ? 0 : 1;
  return { stretch, half, day: day - half * CONCRETE_SITES.half, round } satisfies SlabJob;
}

/**
 * The halves that have opened again in the rounds before a day, and for how many days each has been:
 * only the last time, if it was their turn more than once `within` so many days.
 */
export function* newSlabs(
  life: TileLife,
  today: number,
  { share, kept }: SlabRules,
  within: number,
) {
  const away = inTheWay(life, kept, LONG),
    newer = new Set<string>();
  const since = today + phaseOf(life),
    round = Math.floor(since / REPAIR_SITES.round);
  for (let back = 0; back * REPAIR_SITES.round < within; back++) {
    const stretch = dueIn(life, round - back, share);
    if (!stretch || away(stretch)) continue;
    for (const half of [0, 1] as const) {
      const opened = (round - back) * REPAIR_SITES.round + (half + 1) * CONCRETE_SITES.half;
      const id = `${stretch.seed}/${half}`;
      if (since < opened || since - opened >= within || newer.has(id)) continue;
      newer.add(id);
      yield { stretch: halfOf(stretch, half), days: since - opened };
    }
  }
}
