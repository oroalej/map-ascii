/**
 * What those that fly by the shared time go by, the bats and the flock: that time, and the cursor
 * that shoos them.
 */
import { localMetricProjection } from '@atlas/shared';
import type { LngLat, WildScene } from './scene';

/** A longer gap than this, s, is somewhere else in time: nobody watched, or the clock was set. */
const AWAY = 5;

/**
 * The shared time, but it stands still with everybody else while Life is held. Afterwards they fly a
 * little faster until they have caught up.
 */
export class SharedTime {
  /** The shared time and Life's own in the last frame, and how far they are behind the first, s. */
  private time = -Infinity;
  private clock = 0;
  private lag = 0;
  now = -Infinity;
  /** How long ago the last frame was, s, or 0 while Life is held. */
  dt = 0;

  /** Goes on to a frame. Returns whether they were there in the last one. */
  tick({ time, clock }: WildScene): boolean {
    const [past, lived] = [time - this.time, clock - this.clock];
    [this.time, this.clock] = [time, clock];
    if (past < 0 || past > AWAY) {
      this.lag = this.dt = 0;
      this.now = time;
      return false;
    }
    const lag = this.lag;
    if (lived > 0) this.lag -= Math.min(lag, 0.25 * past);
    else this.lag += past;
    this.dt = Math.min(0.1, past - (this.lag - lag));
    this.now = time - this.lag;
    return true;
  }
}

export const WAVE = {
  /** It moves if it went so many characters within the last so many s. */
  moves: 0.5,
  still: 1,
  /** How long those that it shooed are seen to flee, s. */
  flees: 0.6,
} as const;

/** Meters east and north of somewhere. */
export type Spot = readonly [number, number];
/** Which way the cursor went since the last frame. */
export type Sweep = { from: Spot; to: Spot };
/** The nearest that a sweep came to a place. */
export function nearestOn({ from, to }: Sweep, [x, y]: Spot): Spot {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const on = ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1);
  const share = Math.min(1, Math.max(0, on));
  return [from[0] + dx * share, from[1] + dy * share];
}

/**
 * The visitor's cursor: they mind the whole way it went since the last frame, or a quick wave would be
 * past them unseen. A click is like a hand that comes by.
 */
export class Wave {
  private sweep: { from: LngLat; to: LngLat } | undefined;
  /** Where it hardly moved from, and since when, s. */
  private rest: { at: LngLat; since: number } | undefined;
  private poked: LngLat | undefined;
  private looked = -Infinity;
  /** One that moves shoos them. Of one that lies still they only keep clear. */
  shoos = false;

  /** Looks where the cursor went, or where the visitor clicked. */
  look({ cursor, wide }: WildScene, now: number) {
    const { poked, sweep, rest } = this;
    const on = !poked && now - this.looked < 0.5;
    const at = poked ?? cursor;
    this.poked = undefined;
    this.looked = now;
    this.sweep = at && { from: (on && sweep?.to) || at, to: at };
    const off = at && rest ? Math.hypot(...localMetricProjection([...rest.at]).to(at)) : Infinity;
    if (!at) this.rest = undefined;
    else if (poked || off > WAVE.moves * wide) this.rest = { at, since: now };
    this.shoos = !!this.rest && now - this.rest.since < WAVE.still;
  }
  /** The way it went, if it is there, by a projection to meters. */
  over(to: (at: LngLat) => Spot): Sweep | undefined {
    const { sweep } = this;
    return sweep && { from: to(sweep.from), to: to(sweep.to) };
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.sweep = this.rest = this.poked = undefined;
  }
}
