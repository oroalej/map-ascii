/**
 * How far a street is that is rebuilt while traffic goes on (`Grounds.streets`, SPEC.md §4 "Street
 * works"), by the day alone. They take it block by block, from its first point on: in the one they are
 * at, the lane along either curb is closed from one junction to the next, and the two lanes in the
 * middle carry all of the traffic. Along that they work one behind the other: the first digs, the next
 * lay ducts for the cables, and the last ones pave.
 */
import { localMetricProjection, type RebuiltStreet } from '@atlas/shared';
import { Way } from '../../fields/way';

export const REBUILD = {
  /** Blocks are at least so long, m: shorter ones go with those before them. */
  least: 60,
  /** From where they dig to where all is done behind them, m, and where in that each begins. */
  window: 64,
  ducts: 14,
  fills: 40,
  paves: 52,
  /** How wide the closed lane is, m. */
  lane: 3,
} as const;

export type Block = { from: number; to: number };
/** All that is nearer than `done` is finished; in the `block` they are at, they dig at `front`, m. */
export type Works = { done: number; block?: Block; front: number };

export const lengthOf = ({ line }: RebuiltStreet) => {
  const plane = localMetricProjection(line[0]!);
  return new Way(line.map((at) => plane.to(at))).length;
};

export function blocksOf({ mouths }: Pick<RebuiltStreet, 'mouths'>, length: number): Block[] {
  const out: Block[] = [];
  let from = 0;
  for (const [at] of mouths)
    if (at - from >= REBUILD.least && length - at >= REBUILD.least) {
      out.push({ from, to: at });
      from = at;
    }
  return [...out, { from, to: length }];
}

/** How far they are on a day (since 1970): nothing before the first one. */
export function worksOn(
  { days: [first, last] }: Pick<RebuiltStreet, 'days'>,
  blocks: readonly Block[],
  day: number,
): Works | undefined {
  if (day < first) return undefined;
  const length = blocks.at(-1)!.to;
  const gone = ((day - first + 0.5) / (last - first)) * length;
  const block = blocks.find(({ to }) => gone < to);
  if (!block) return { done: length, front: length };
  const { from, to } = block;
  // To dig takes less long than all that comes after it.
  const left = (to - gone) / (to - from);
  const front = from + (1 - left * left) * (to - from + REBUILD.window);
  return { done: Math.max(from, front - REBUILD.window), block, front };
}
