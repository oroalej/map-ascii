/** Broken traffic lights that blink amber (`Surroundings.faults`): the nearest is heard to tick. */
import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN, type Level } from './mix';
import { closeness, fade, hearFrom, nearness } from './view';

/** Half a blink, s: the relay ticks as the light comes on, and tocks as it goes out. */
export const HALF_BLINK = 0.5;
/** Ticks are set this far ahead, in seconds, so that a late look doesn't break the beat. */
const AHEAD = 0.2;
/** Up to this share of a blink off the light, the ticks keep their beat. */
const LOOSE = 0.12;

/** One tick (take 0) or tock (1), `delay` seconds from now. */
export type Tick = { take: number; delay: number; level: Level };

export class Flasher {
  /** Up to when the ticks are told, s. */
  private told = -Infinity;
  /** A moment at which the light came on, s. */
  private lit = 0;

  /** The ticks in the `seconds` after `now` (s) that weren't told of yet, in step with the light. */
  step(s: Surroundings, now: number, seconds: number): Tick[] {
    const from = Math.max(now, this.told);
    const until = now + seconds + AHEAD;
    this.told = until;
    // Another year has no traffic lights.
    if (!s.faults.length || s.past) return [];
    const { near, pan, lit } = s.faults
      .map((fault) => {
        const at = hearFrom(s, fault);
        return { near: closeness(at, carryOf('flasher')), pan: 0.7 * at.pan, lit: now - fault.lit };
      })
      .reduce((best, one) => (one.near > best.near ? one : best));
    // How long ago it lit up is only known to within a step of the simulation.
    const off = (lit - this.lit) / (2 * HALF_BLINK);
    if (Math.abs(off - Math.round(off)) > LOOSE) this.lit = lit;
    const gain = SHOT_GAIN.flasher * nearness(s.zoom) * fade(near);
    if (gain < 0.004) return [];
    const out: Tick[] = [];
    const at = (k: number) => this.lit + k * HALF_BLINK;
    for (let k = Math.ceil((from - this.lit) / HALF_BLINK); at(k) < until; k++)
      out.push({
        take: Math.abs(k % 2),
        delay: at(k) - now,
        // Never quite alike, or it would be a machine that ticks and not a street.
        level: { gain: gain * (0.85 + 0.15 * Math.random()), pan, near },
      });
    return out;
  }
}
