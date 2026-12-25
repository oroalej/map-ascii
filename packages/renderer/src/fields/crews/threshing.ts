/**
 * The thresher at the corner of a farm whose rice is cut (SPEC.md §4 "Rice plots"), only on a map that
 * leans: what the carrier brings to the stack is fed into it, and it throws the straw out in an arc,
 * onto a heap that grows. How much has gone through it is a sum over the farm's own round, as is all
 * else there (reapers.ts).
 */
import type { Art } from '../../drawings/stamps';
import { sample } from '../../life/exhaust';
import { apart, clamp } from '../../math';
import type { LiveTouch, Paints, Pen } from '../../touch/touches';
import type { LngLat } from '../../wildlife/scene';
import type { Spot } from '../land';
import type { Plan } from './reapers';

/** Where all of it is, m along and across from the corner that the work starts from, into the farm. */
export const PLACES = {
  middle: [1.5, 1.6],
  /** Where the straw leaves it, and the middle of the heap that it falls on. */
  mouth: [1.6, 3],
  heap: [2.5, 7.3],
  /** Whoever feeds it goes from the stack to the tray, and back. */
  stack: [4.3, 2.4],
  tray: [3.1, 1.9],
  sacks: [3.4, -0.3],
} as const satisfies Record<string, Spot>;
/** How large the machine is, along and across, and how high, m. */
const MACHINE = { long: 1.8, deep: 3, high: 1.7 } as const;
export const THRESHES = {
  /** So long after a load came it runs, s, and at most for so long, the last time for so long; and that much of each load goes through. */
  after: 3,
  most: 160,
  last: 60,
  share: 0.75,
  /** So long after the last of it the straw is taken away, and in how long, s: before the rice is up again. */
  clears: { rests: 20, takes: 70 },
  /** From the stack to the tray and back, s. */
  turn: 5,
} as const;
/** How large the heap gets, m, and how high; and the stack that it all comes from. */
export const HEAP = { radius: 2.1, high: 1.5, paints: [0xf2c552, 0xa9803a] } as const;
/** The straw in the air: how many bits, how long one flies, s, how high over the mouth, how far off, m, and from how near it shows. */
const ARC = {
  bits: 30,
  seconds: 1.1,
  mouth: 1.4,
  over: 1.5,
  wide: 0.55,
  far: 1.3,
  blown: 0.5,
} as const;
const BITS = ["'", '/', '-', '\\', '"', ',', '~'] as const;
const STRAW = [0xffdc73, 0xf2c552, 0xd2a844, 0xfff0b0] as const;
/** What it is painted with, the engine and the sieves on top, and the grain in its sacks. */
const PAINTS: Paints = [0xe8703a, 0x7fb4e8, 0xe6dcc4];
const SACKS = 5;
const Dice = { bit: 661 } as const;

export type Threshed = {
  /** What still lies on the stack, and what lies on the heap, both as shares of the whole harvest. */
  left: number;
  heap: number;
  /** What it has threshed so far in all, 0-1. */
  done: number;
  /** For how long it has been running, s, while it does. */
  runs: number | undefined;
};
/** What the thresher has done `t` s into the farm's round. */
export function threshedAt({ loads }: Pick<Plan, 'loads'>, t: number): Threshed {
  let [brought, done, ends] = [0, 0, Infinity];
  let runs: number | undefined;
  for (const [i, load] of loads.entries()) {
    if (load.t > t) break;
    const next = loads[i + 1]?.t;
    const starts = load.t + THRESHES.after;
    // Whoever feeds it is back at the tray by the end.
    const most = next === undefined ? THRESHES.last : Math.min(THRESHES.most, next - load.t - 4);
    const takes = Math.max(1, Math.floor(most / THRESHES.turn)) * THRESHES.turn;
    const share = (t - starts) / takes;
    // With the last one goes all that they had left.
    const goes = next === undefined ? 1 - done : (load.share - brought) * THRESHES.share;
    done += goes * clamp(share);
    if (share >= 0 && share < 1) runs = t - starts;
    if (next === undefined) ends = starts + takes;
    brought = load.share;
  }
  const { rests, takes } = THRESHES.clears;
  return { left: brought - done, heap: done * (1 - clamp((t - ends - rests) / takes)), done, runs };
}

/** Whether a click there, in the farm's own coordinates, is rather for the machine than for the stack beside it. */
export const atMachine = (plan: Pick<Plan, 'corner' | 'inward' | 'stack'>, at: Spot): boolean => apart(at, cornerPlace(plan, PLACES.middle)) < apart(at, plan.stack); // prettier-ignore

/** A place there, in the farm's own coordinates. */
export const cornerPlace = ({ corner, inward }: Pick<Plan, 'corner' | 'inward'>, [x, y]: Spot): Spot => [corner[0] + inward[0] * x, corner[1] + inward[1] * y]; // prettier-ignore

/** Whoever feeds it: where they are, which way they look, how far they have walked, m, and what they do. */
export function feederAt(
  plan: Pick<Plan, 'corner' | 'inward'>,
  runs: number | undefined,
): { at: Spot; way: Spot; walked: number; does: 'waits' | 'walks' | 'works'; laden: boolean } {
  const { stack, tray } = PLACES;
  const [u, v] = plan.inward;
  const far = Math.hypot(stack[0] - tray[0], stack[1] - tray[1]);
  const to: Spot = [((stack[0] - tray[0]) / far) * u, ((stack[1] - tray[1]) / far) * v];
  const at = (share: number) => cornerPlace(plan, [tray[0] + (stack[0] - tray[0]) * share, tray[1] + (stack[1] - tray[1]) * share]); // prettier-ignore
  const machine: Spot = [-u, 0],
    pile: Spot = [u * 0.8, v * 0.6];
  if (runs === undefined) return { at: at(0), way: [u, v], walked: 0, does: 'waits', laden: false };
  const turn = Math.floor(runs / THRESHES.turn),
    into = runs / THRESHES.turn - turn;
  const walked = 2 * far * turn;
  if (into < 0.25) return { at: at(0), way: machine, walked, does: 'works', laden: false };
  if (into < 0.45) return { at: at((into - 0.25) / 0.2), way: to, walked: walked + (far * (into - 0.25)) / 0.2, does: 'walks', laden: false }; // prettier-ignore
  if (into < 0.7)
    return { at: at(1), way: pile, walked: walked + far, does: 'works', laden: into > 0.58 };
  const back = Math.min(1, (into - 0.7) / 0.2);
  return { at: at(1 - back), way: [-to[0], -to[1]], walked: walked + far * (1 + back), does: back < 1 ? 'walks' : 'works', laden: true }; // prettier-ignore
}
/** What stands on the ground, a slice for every so much of its height: the lower ones are its sides. */
type Slice = { high: number; art: () => Art; key: string; paints: Paints };
const SLICE = 0.3;
function stacked(id: number, at: LngLat, slices: readonly Slice[]): LiveTouch[] {
  return slices.map(({ high, art, key, paints }, i) => ({
    id: id + i / 16,
    at,
    seconds: Infinity,
    age: 0,
    layer: 'ground',
    // In front of the crop that it leans over.
    up: high,
    // Only the lowest keeps the ground round it clear, or each would wipe out the sides of the last.
    draw: (pen) => pen.art({ key: `thresher:${key}`, art, ...(i && { bare: true }) }, 0, 0, paints),
  }));
}
const quarter = (at: number) => Math.round(at * 4) / 4;

/** A round heap, from its foot up, each ring of it `ringed` as from straight above. */
export function heaped(
  id: number,
  at: LngLat,
  { radius, high, key, paints }: { radius: number; high: number; key: string; paints: Paints },
  { wide, tall }: Pick<Pen, 'wide' | 'tall'>,
  ringed: (across: number, down: number) => Art,
): LiveTouch[] {
  const count = Math.max(1, Math.round(high / SLICE));
  return stacked(
    id,
    at,
    Array.from({ length: count + 1 }, (_, i): Slice => {
      const up = i / (count + 0.35);
      const reach = radius * Math.sqrt(1 - up * up);
      const [across, down] = [quarter(reach / wide), quarter(reach / tall)];
      return {
        high: up * high,
        key: `${key}/${across}x${down}`,
        paints,
        art: () => ringed(across, down),
      };
    }),
  );
}

/** A side of the machine, or its top, so many characters across and down. `end`: which of its ends the engine is at. */
export function machineArt(
  cols: number,
  rows: number,
  part: 'wheels' | 'side' | 'top',
  end: -1 | 1,
): Art {
  const upright = rows > cols / 1.6;
  return Array.from({ length: rows }, (_, row): [string, string] => {
    let [glyphs, roles] = ['', ''];
    for (let col = 0; col < cols; col++) {
      const edge = row === 0 || row === rows - 1 || col === 0 || col === cols - 1;
      const along = upright ? (row + 0.5) / rows : (col + 0.5) / cols;
      const from = end > 0 ? 1 - along : along;
      let [glyph, role] = ['#', edge ? 'd' : 'p'];
      if (part === 'wheels') {
        const wheel = (row === 0 || row === rows - 1) && (col === 0 || col === cols - 1);
        [glyph, role] = wheel ? ['O', 'w'] : [' ', ' '];
      } else if (part === 'side') [glyph, role] = [(col + row) % 3 ? '=' : '#', 'd'];
      else if (from < 0.3) [glyph, role] = edge ? ['%', 'a'] : ['@', 'a'];
      else if (from > 0.75) [glyph, role] = ['H', 'h'];
      else [glyph, role] = edge ? [upright ? '|' : '=', 'l'] : [(row + col) & 1 ? '=' : '#', 'p'];
      [glyphs, roles] = [glyphs + glyph, roles + role];
    }
    return [glyphs, roles];
  });
}
/** The machine: `turned` where the farm's longer side goes down the screen, and `inward` as it lies there. */
export function machine(
  id: number,
  at: LngLat,
  { inward }: Pick<Plan, 'inward'>,
  turned: boolean,
  { wide, tall }: Pick<Pen, 'wide' | 'tall'>,
): LiveTouch[] {
  const { long, deep, high } = MACHINE;
  const odd = (at: number) => Math.max(1, Math.round((at - 1) / 2) * 2 + 1);
  const [cols, rows] = (turned ? [deep / wide, long / tall] : [long / wide, deep / tall]).map(odd) as [number, number]; // prettier-ignore
  const end = inward[1] > 0 ? -1 : 1;
  const part = (up: number, name: 'wheels' | 'side' | 'top'): Slice => ({
    high: up,
    key: `${name}${cols}x${rows}${end}`,
    paints: PAINTS,
    art: () => machineArt(cols, rows, name, end),
  });
  const sides = Math.round(high / SLICE) - 2;
  return stacked(id, at, [
    part(0.2, 'wheels'),
    ...Array.from({ length: sides }, (_, i) => part((i + 2) * SLICE, 'side')),
    part(high, 'top'),
  ]);
}

/** The straw on its way to a heap that is so high by now, `off` m east and south. */
export function strawArc(
  seed: number,
  clock: number,
  off: Spot,
  heap: number,
  blows: Spot,
): (pen: Pen) => void {
  const far = Math.hypot(...off) || 1;
  const [ax, ay] = [-off[1] / far, off[0] / far];
  return ({ mark, wide, tall }) => {
    for (let i = 0; i < ARC.bits; i++) {
      const at = clock / ARC.seconds + i / ARC.bits,
        turn = Math.floor(at),
        share = at - turn;
      const dice = (tag: number) => sample(seed + turn, i * 4 + tag, Dice.bit);
      // It comes out as one, and spreads as it flies.
      const aside = (dice(0) - 0.5) * 2 * ARC.wide * (0.25 + share);
      const lands = share * (0.88 + 0.24 * dice(1));
      const wind = ARC.blown * share * share;
      const up = ARC.mouth + (heap * 0.8 - ARC.mouth) * share + 4 * ARC.over * share * (1 - share);
      mark(
        BITS[(turn + i * 3 + Math.floor(share * 5)) % BITS.length]!,
        (off[0] * lands + ax * aside + blows[0] * wind) / wide,
        (off[1] * lands + ay * aside + blows[1] * wind) / tall,
        STRAW[Math.floor(dice(2) * STRAW.length)]!,
        false,
        up,
      );
    }
  };
}
/** From how near the straw shows in the air, m a character, and how fast it goes at most, m/s. */
export const FLIES = { far: ARC.far, fastest: 5 } as const;

/** The grain in its sacks, side by side on the dike: one more for every fifth of the harvest. */
export const sacks =
  (done: number, along: Spot) =>
  ({ mark, wide, tall }: Pen) => {
    for (let i = 0; i < Math.floor(done * SACKS + 0.02); i++) {
      const far = 0.6 * i;
      mark('8', (along[0] * far) / wide, (along[1] * far) / tall, i % 2 ? 0xe6dcc4 : 0xcdbf9c);
    }
  };
