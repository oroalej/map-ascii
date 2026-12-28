/**
 * What the map keeps of the lightning that a visitor calls down. The rest of it (atlas/strikes.ts) only
 * loads with the menu's tools (atlas/calls.ts).
 */
import type { Strike } from '../life/lightning';
import { sample } from '../life/random';

type LngLat = readonly [number, number];
/** What it comes down on. */
export type Target = {
  at: LngLat;
  /** Where that is seen, CSS px, and what it counts as high on a map that leans. */
  point: readonly [number, number];
  high: number;
  does: (now: number) => void;
};

/** After one of them the next waits so long, s, and it is still told of so long after: until its thunder has gone. */
export const STRIKE = { apart: 1.2, lasts: 4 } as const;

/** A storm's are numbered by their slot of time, which comes nowhere near that. */
const OWN = 2 ** 31;

export class StrikesState {
  private count = 0;
  /** Those that have been clicked, one after the other; since when it is the first one's turn, and whether that was said. */
  waits: (Target & { since?: number; told?: boolean })[] = [];
  /** The last that came down, and when. */
  private last: (Omit<Strike, 'since'> & { struck: number }) | undefined;
  /** What it does by and by. */
  later: { from: number; does: (now: number) => void }[] = [];

  /** That one, while there is still something of it to see or hear, `ahead` ms from now. */
  now(now: number, ahead = 0): Strike | undefined {
    const { last } = this;
    if (!last) return undefined;
    const { struck, ...strike } = last;
    const since = (now + ahead - struck) / 1000;
    return since >= 0 && since < STRIKE.lasts ? { ...strike, since } : undefined;
  }
  /** Whether another one that came down then is none to be seen, as this one was on. */
  hides(struck: number) {
    const { last } = this;
    return !!last && struck >= last.struck && struck < last.struck + 1000 * STRIKE.lasts;
  }
  /** Whether the light of the last one is long enough ago. */
  rested(now: number) {
    return !this.last || now - this.last.struck > 1000 * STRIKE.apart;
  }
  strike(there: Pick<Strike, 'at' | 'side' | 'far' | 'thunder'>, now: number) {
    return (this.last = { ...there, id: OWN + ++this.count, twice: false, struck: now });
  }
  dice(tag: number) {
    return sample(this.count, tag, 0x5712);
  }
  clear() {
    this.last = undefined;
    this.waits = [];
    this.later = [];
  }
}
