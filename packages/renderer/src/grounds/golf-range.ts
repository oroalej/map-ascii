/** Who hits ball after ball from the mats of a driving range, by the shared time. */
import type { Spot } from '../fields/land';
import { sample } from '../life/random';
import { GOLF_LOOK } from '../shaders/grounds/golf';
import type { Course } from './course';
import { facing, ROUND, type Hit } from './golf-round';
import { off, unit } from './ways';

export const RANGE = {
  /** Which share of the mats somebody stands at, and how often they hit, s. */
  busy: 0.35,
  every: 13,
  /** How far their balls go, m, and how far aside of straight on, as a share of that. */
  far: [45, 105],
  aside: 0.32,
} as const;
const Dice = { busy: 741, begins: 742, far: 743, aside: 744 } as const;

/** Somebody at a mat: where they stand, how they look at their ball, and that ball. */
export type Bay = { at: Spot; way: Spot; ball: Spot; out: Spot };

export function rangeOf({ id, range }: Course): Bay[] {
  if (!range) return [];
  const [a, b] = range.mats;
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const line = unit([b[0] - a[0], b[1] - a[1]]);
  // The first end is on the left of whoever looks out over the range.
  const out: Spot = [line[1], -line[0]];
  const bays: Bay[] = [];
  for (let i = 0; (i + 1) * GOLF_LOOK.bay <= long; i++) {
    if (sample(id.length * 131, i, Dice.busy) > RANGE.busy) continue;
    const ball = off(a, line, (i + 0.5) * GOLF_LOOK.bay + 0.3);
    const way = facing({ from: ball, to: off(ball, out, 1) });
    bays.push({ ball, out, way, at: off(ball, way, -ROUND.stance) });
  }
  return bays;
}

/** The last ball somebody hit there, and how long ago. */
export function strokeAt(
  { ball, out }: Bay,
  seed: number,
  i: number,
  time: number,
): { hit: Hit; age: number } {
  const since = time + sample(seed, i, Dice.begins) * RANGE.every;
  const nth = Math.floor(since / RANGE.every);
  const dice = (tag: number) => sample(seed + i * 53, nth & 0xffff, tag);
  const long = RANGE.far[0] + (RANGE.far[1] - RANGE.far[0]) * dice(Dice.far);
  const to = off(ball, out, long, long * RANGE.aside * (dice(Dice.aside) - 0.5));
  return {
    hit: { player: 0, at: 0, from: ball, to, flies: ROUND.flies[0] + long * ROUND.flies[1], high: long * 0.17, holed: false, wild: 0 }, // prettier-ignore
    age: since - nth * RANGE.every,
  };
}
