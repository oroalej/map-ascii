/** Broken traffic lights that blink amber (`Surroundings.faults`): the nearest is heard to tick. */
import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN, type Level } from './mix';
import { closeness, fade, hearFrom, nearness } from './view';

/** Half a blink, s: the relay ticks as the light comes on, and tocks as it goes out. */
export const HALF_BLINK = 0.5;
/** Ticks are set this far ahead, in seconds, so that a late look doesn't break the beat. */
const AHEAD = 0.2;

/** One tick (take 0) or tock (1), `delay` seconds from now. */
export type Tick = { take: number; delay: number; level: Level };

export class Flasher {
  /** Up to when the ticks are told, s. */
  private told = -Infinity;

  /** The ticks in the `seconds` after `now` (s) that weren't told of yet, all on one clock. */
  step(s: Surroundings, now: number, seconds: number): Tick[] {
    const from = Math.max(now, this.told);
    const until = now + seconds + AHEAD;
    this.told = until;
    // Another year has no traffic lights.
    if (!s.faults.length || s.past) return [];
    const { near, pan } = s.faults
      .map((fault) => {
        const at = hearFrom(s, fault);
        return { near: closeness(at, carryOf('flasher')), pan: 0.7 * at.pan };
      })
      .reduce((best, one) => (one.near > best.near ? one : best));
    const gain = SHOT_GAIN.flasher * nearness(s.zoom) * fade(near);
    if (gain < 0.004) return [];
    const out: Tick[] = [];
    for (let k = Math.ceil(from / HALF_BLINK); k * HALF_BLINK < until; k++)
      out.push({
        take: k % 2,
        delay: k * HALF_BLINK - now,
        // Never quite alike, or it would be a machine that ticks and not a street.
        level: { gain: gain * (0.85 + 0.15 * Math.random()), pan, near },
      });
    return out;
  }
}
