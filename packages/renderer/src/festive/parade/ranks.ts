/** The contingents: blocks of people in uniform who march in step, with an officer and a guidon. */
import type { FormationBlock } from '../../life/formation-layout';
import { clamp, dimmed, ease, mix, On, type Ink } from '../../scenes/stage';
import type { Track } from './track';

/** What one of them wears: cap or helmet, coat, and what shows of legs and gloves as they swing. */
export type Uniform = readonly [cap: Ink, coat: Ink, swing: Ink];

/** Steps a second: quick time, as the drums beat it. */
export const TEMPO = 2;
/** From one rank to the next, m, as the formation has them, and half as far as the files reach. */
const RANK = 2,
  FILES = 2;

const UNIFORMS: readonly Uniform[] = [
  // The army, the navy, the police, cadets with white gloves, the air force, scouts, nurses, marines.
  [0xe4f7a4, 0x74bd45, 0x4c8a34],
  [0xffffff, 0xdfe8fa, 0x4d74dc],
  [0xc4d6ff, 0x4a76ff, 0x3558d0],
  [0xfff0b0, 0xd9a94c, 0xffffff],
  [0xf4f8ff, 0x5cb4ff, 0x3c7fd4],
  [0xffe39a, 0xc98a48, 0x46d078],
  [0xffffff, 0xf0a8c0, 0xffffff],
  [0xffffff, 0xe8503f, 0x3a5ac8],
  [0xffd24a, 0x9aae6c, 0x6a7a4c],
];
/** Road between those who march. */
export const BARE = [' ', 0] as const;
const WHITE: Ink = 0xffffff,
  STEEL: Ink = 0xe4ecf6;

/** Which uniform a contingent wears: never that of the one before it. */
export const uniformOf = (index: number) => UNIFORMS[(index * 4) % UNIFORMS.length]!;

/**
 * A salute, in s: the officer calls it, and after that the hands go up, one rank behind the other;
 * at the next call all of them drop at once, and the block stamps.
 */
export const SALUTE = { calls: 0.5, runs: 1.2, drops: 3.7, stamps: 4.4, lasts: 5.2 } as const;
/** How far up a rank's hands are, 0-1, `share` of the way to the back of the block. */
function saluted(age: number | undefined, share: number) {
  if (age === undefined) return 0;
  const up = ease(0, 0.18, age - SALUTE.calls - share * SALUTE.runs);
  return up * (1 - ease(0, 0.25, age - SALUTE.drops));
}

/** How far ahead of the first rank the officer goes, and who carries the guidon, m. */
export const OFFICER = 3.6;
const GUIDON = 5.6;

/**
 * One contingent whose first rank is `front` m along. `age`: how long ago it was told to salute, s.
 * Returns whether any of it is on the screen.
 */
export function contingent(track: Track, block: FormationBlock, front: number, age?: number) {
  const { stage } = track;
  const first = track.sliceAt(front);
  const last = track.sliceAt(front - block.length);
  const wears = uniformOf(block.index);
  const step = stage.beat(TEMPO);
  const stamps = age !== undefined && age > SALUTE.stamps && age < SALUTE.stamps + 0.35;
  let seen = false;
  for (let i = first; i > last; i--) {
    if (!track.sees(i, 12)) continue;
    seen = true;
    const rows = Math.max(1, Math.round(RANK / track.each(i)));
    const behind = first - i;
    const [rank, r] = [Math.floor(behind / rows), behind % rows];
    // Nobody of a rank that has no room for its legs.
    if (r === 0 && rows > 2 && i - last < rows - 1) break;
    const hands = saluted(age, behind / Math.max(1, first - last));
    rankOf(track, i, { rank, r, rows, step, hands, wears, stamps });
  }
  if (first - last > 0 || front >= 0) seen = leaders(track, wears, front, age) || seen;
  return seen;
}

type Rank = {
  rank: number;
  /** Which of the slices of this rank it is, from its front, and how many it has. */
  r: number;
  rows: number;
  step: number;
  hands: number;
  wears: Uniform;
  stamps: boolean;
};

/** A slice of a block: caps, coats, or the legs and arms that swing between two ranks. */
function rankOf(track: Track, i: number, { rank, r, rows, step, hands, wears, stamps }: Rank) {
  const [cap, coat, swing] = wears;
  const [from, count] = track.ranks(i, FILES);
  const upright = track.upright[i]!;
  const each = Math.max(1, Math.round((Math.abs(track.out[i]!) * 6.2) / 5.4));
  /** Every other rank has the other foot ahead, so the steps ripple through the block. */
  const odd = (rank + step) & 1;
  const head = mix(cap, WHITE, 0.55 * hands),
    body = mix(odd ? coat : mix(coat, swing, 0.6), WHITE, 0.55 * hands + (stamps ? 0.35 : 0));
  for (let k = 0; k < count; k++) {
    const file = k % each;
    let dot: readonly [string, Ink] | undefined;
    if (upright) {
      if (r === 0) {
        // Their shoulders lie along the row, a cap between two of them.
        const capped = each < 3 ? k % 2 === 0 : file === 1;
        const blank = each > 3 && file === 3;
        if (!blank) dot = capped ? ['@', head] : ['#', body];
      } else if (r === 1) {
        const steps = each < 3 ? ((k + step) & 1) === 0 : file === (odd ? 0 : 2);
        if (steps) dot = [odd ? '/' : '\\', dimmed(mix(coat, swing, 0.5), 0.25)];
      }
    } else if (each > 2 ? file < 3 : file === 0) {
      const middle = each < 3 || file === 1;
      const lead = rows > 3 ? 1 : 0;
      if (r === lead && rows === 1) dot = rank & 1 ? ['#', body] : ['@', head];
      else if (r === lead) dot = middle ? ['@', head] : ['#', body];
      else if (r === lead + 1) dot = middle ? ['#', body] : undefined;
      else if (middle && ((r < lead && odd) || (r === lead + 2 && (rows < 4 ? odd : !odd))))
        dot = ['-', dimmed(mix(coat, swing, 0.5), 0.2)];
    }
    // The white gloves at their caps, one rank after the other.
    if (hands > 0.5 && dot && dot[0] !== '@') dot = [upright ? "'" : '"', WHITE];
    // Between them is bare road, whatever hangs over it.
    track.put(i, from + k, ...(dot ?? BARE));
  }
}

/** The officer with a sword, alone before the first rank, and who carries the guidon before them. */
function leaders(track: Track, [cap, coat]: Uniform, front: number, age?: number) {
  const { stage } = track;
  const officer = track.place(front + OFFICER, track.layout.across(front + OFFICER, 0));
  if (!officer) return false;
  const { x, y, angle } = officer;
  if (!stage.sees(x, y, 12)) return false;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ahead, down] = [Math.sign(Math.round(cos)) * stage.wide, Math.sign(Math.round(sin)) * stage.tall]; // prettier-ignore
  if (stage.wide < 2.6) {
    stage.mark(x, y, '@', WHITE, On.land);
    const raised = age !== undefined && age < SALUTE.lasts - 1;
    stage.mark(x + ahead, y + down, raised ? '|' : '/', raised ? WHITE : STEEL, On.land);
  }
  const s = front + GUIDON;
  const guidon = track.place(s, track.layout.across(s, 1.1));
  if (!guidon) return true;
  if (stage.wide < 2.6) stage.mark(guidon.x, guidon.y, '@', cap, On.land);
  // Small and swallow-tailed, it flies back over its bearer's shoulder.
  const long = Math.max(1, Math.round(1.7 / stage.wide));
  for (let n = 0; n < long; n++) {
    const flaps = Math.sin(stage.time * 7 - n * 1.7 + front);
    const off = stage.wide < 0.8 && flaps > 0.5 ? stage.tall : 0;
    stage.mark(guidon.x + stage.wide * (n + 1), guidon.y - off, n === long - 1 && long > 1 ? '=' : '#', mix(coat, WHITE, clamp(0.35 + 0.3 * flaps)), On.land); // prettier-ignore
  }
  return true;
}
