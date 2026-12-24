/**
 * How palay lies along the roads for a share of the way into its heap (gather.ts): what the ground
 * and whoever works there both go by, and all of it that a map without rice fields loads.
 */
import type { PalayFixture } from './fixtures';
import { ramp } from './sky';

/** Something of a strip's own, 0-1: its slot's hash already says how often it is in use. */
export const ownOf = ({ hash }: Pick<PalayFixture, 'hash'>) => (hash * 977) % 1;

/** What of all that is done at which share: they run there, sweep, and then pull the tarp over it. */
const STAGES = { sweep: [0.22, 0.74], tarp: [0.79, 0.94] } as const;
export const SWEPT = STAGES.sweep[1],
  COVERED = STAGES.tarp[1];
/** How far the grain is drawn together, 0-1, and how far the tarp is pulled over it. */
export function sweepOf(share: number): number {
  const at = ramp(share, ...STAGES.sweep);
  return at * at * (3 - 2 * at);
}
export const tarpOf = (share: number) => ramp(share, ...STAGES.tarp);

/** The heap in the middle of a strip: half its length as a share of the strip's and at least, m. */
export const HEAP = { share: 0.16, least: 2.4, wide: 1.15, tarp: 0.45 } as const;
export const heapOf = (length: number) => Math.max(HEAP.least, HEAP.share * length);
/** How far from a strip's middle its grain ends, m. */
export const edgeOf = (length: number, share: number) =>
  length / 2 + (heapOf(length) - length / 2) * sweepOf(share);
/** From which end of a strip the tarp is pulled over: -1 where it starts, 1 where it ends. */
export const pulledFrom = (own: number): 1 | -1 => (own < 0.5 ? -1 : 1);

/** Whoever rakes a strip, up it and down it, a lane at a time. */
export const RAKE = {
  /** m/s; and s to step over into the next lane at either end. */
  speed: 0.55,
  turn: 4,
  /** The lanes' middles, m beside the strip's, and how far from its ends they turn. */
  lanes: [-0.95, 0.05, 1],
  inset: 1.2,
  /** How far behind them the rake is, m. */
  behind: 1.5,
} as const;
