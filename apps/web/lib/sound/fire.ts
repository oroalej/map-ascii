import type { Surroundings } from '@atlas/renderer';
import { type Cry, heardAt } from './wild';

type Place = Surroundings['places'][number];

/** What was going on at the last look is no longer known after so long, s. */
const STALE = 1;

/**
 * Those who watch a house burn (SPEC.md §4 "House fires"), when the hoses have put it out: they cheer
 * once. What crackles, sprays and steams there goes on by itself (mix.ts), and what breaks is heard
 * as it does (taps.ts).
 */
export class Blaze {
  private looked = -Infinity;
  /** The fire that water comes down on, while it burns. */
  private fought: Place | undefined;

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    if (now - this.looked > STALE) this.fought = undefined;
    this.looked = now;
    const at = (kind: Place['kind']) => s.places.find((place) => place.kind === kind);
    const fire = at('fire');
    if (fire) {
      if (this.fought || at('hose')) this.fought = fire;
      return [];
    }
    const { fought } = this;
    this.fought = undefined;
    // Without steam it hasn't been put out: it is only gone from the map.
    return fought && at('steam') ? heardAt(s, fought, 'cheer') : [];
  }
}
