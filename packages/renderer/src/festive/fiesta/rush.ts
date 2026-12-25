/** What a click does to a ride: it runs ahead for a few seconds, and is back at its own pace again. */
import { ease } from '../../scenes/stage';

/** How much faster it goes at most, how soon it does, and from when until when it slows down, s. */
const FASTER = 2.6,
  UP = 0.35,
  [SLOWS, DONE] = [4.5, 8];

/** What `ease(from, to, at)` adds up to until `at`. */
const eased = (from: number, to: number, at: number) => {
  const share = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return (to - from) * (share ** 3 - share ** 4 / 2) + Math.max(0, at - to);
};
const extra = (age: number) => FASTER * (eased(0, UP, age) - eased(SLOWS, DONE, age));

export class Rushes {
  private readonly of = new Map<string, { at: number; before: number }>();

  /** Anew, and while it still runs, on from as fast as it goes. */
  start(key: string, time: number) {
    const last = this.of.get(key);
    const rush = this.how(key, time);
    const at = time - UP * rush;
    this.of.set(key, { at, before: (last ? this.ahead(key, time) : 0) - extra(time - at) });
  }
  /** How much of its rush it is in, 0-1. */
  how(key: string, time: number) {
    const age = time - (this.of.get(key)?.at ?? -Infinity);
    return ease(0, UP, age) * (1 - ease(SLOWS, DONE, age));
  }
  /** Since when, s. */
  since(key: string, time: number) {
    return time - (this.of.get(key)?.at ?? -Infinity);
  }
  /** How many of its own seconds a ride is ahead of the others. */
  ahead(key: string, time: number) {
    const rush = this.of.get(key);
    return rush ? rush.before + extra(time - rush.at) : 0;
  }
  clear() {
    this.of.clear();
  }
}
