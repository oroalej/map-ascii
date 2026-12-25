/** One car on its track into a bay or out of it: how fast, and for whom it stops. */
import type { Pose } from '../curves';
import type { Mover } from '../simulate';
import type { Body } from '../occupancy';
import { groundOf } from './streets';
import { poseOn, type Track } from './turns';
import type { Bay } from './types';
import type { Yard } from './yard';

/** m/s, m/s² and m. */
const MOVES = {
  ahead: 1.7,
  back: 1.25,
  starts: 1,
  stops: 1,
  brakes: 2.5,
  /** Out of a bay nose first, it is under way as it gets to its lane. */
  leaves: 1.6,
  /** It looks this far beyond where it could stop. */
  sees: 1,
  /** Whoever stands in its way for so long has it go back where it came from, s. */
  gives: 8,
} as const;

export class Maneuver {
  /** Metres along the track, which leads into the bay whichever way it goes. */
  at: number;
  v = 0;
  slows = false;
  /** Whether it goes back to where it began, and for how long it has stood. */
  returns = false;
  private stood = 0;
  /** All the ground it needs, m: nobody else turns there meanwhile. */
  readonly ground: readonly Body[];
  constructor(
    private readonly yard: Yard,
    private readonly mover: Mover,
    private readonly track: Track,
    private readonly way: { back: boolean; out: boolean; bay: Bay },
  ) {
    this.at = way.out ? track.length : 0;
    this.ground = groundOf(track, way.back, way.out, mover.vehicle!, yard.life.perMeter);
    yard.streets.turning.add(this);
    yard.streets.keepOff(this, way.bay.line, ...yard.streets.stretch(track, way.bay));
  }
  /** In reverse gear. */
  get reverses(): boolean {
    return this.way.back !== this.out;
  }
  /** Which way it goes along its track now. */
  private get out(): boolean {
    return this.way.out !== this.returns;
  }
  /** How much of it is behind it, 0-1. */
  get done(): number {
    const { length } = this.track;
    return Math.min(1, Math.max(0, this.way.out ? 1 - this.at / length : this.at / length));
  }

  /** Moves it on. Whether it is there. */
  step(dt: number): boolean {
    const { track } = this;
    if (this.stood > MOVES.gives) {
      this.returns = !this.returns;
      this.stood = 0;
    }
    const { out } = this;
    const left = out ? this.at : track.length - this.at;
    if (left <= 0.005) {
      this.slows = false;
      return true;
    }
    const last = out && this.way.back ? MOVES.leaves : 0;
    const target = this.blocked()
      ? 0
      : Math.min(
          this.reverses ? MOVES.back : MOVES.ahead,
          // The last bit at a crawl, or it would never get there.
          Math.max(0.06, Math.sqrt(last * last + 2 * MOVES.stops * left)),
        );
    const v =
      target >= this.v
        ? Math.min(target, this.v + MOVES.starts * dt)
        : Math.max(target, this.v - MOVES.brakes * dt);
    this.slows = v < this.v - 1e-6 || (v === 0 && !this.reverses);
    this.v = v;
    this.stood = v ? 0 : this.stood + dt;
    const step = Math.min(left, v * dt);
    this.at += out ? -step : step;
    return false;
  }

  /** Whether someone is right where it is about to be. */
  private blocked(): boolean {
    const { yard, mover, way, track, at, v, out } = this;
    const sees = (v * v) / (2 * MOVES.brakes) + MOVES.sees;
    const to = out ? at - sees : at + sees;
    // Where it has just come from it may brush those who came closer meanwhile.
    return yard.streets.meets(mover, track, way.back, at, to, this.returns ? -0.3 : undefined);
  }

  pose(): Pose {
    return poseOn(this.track, this.at, this.way.back, { x: 0, y: 0, hx: 0, hy: 0 });
  }
  /** Where its track meets the lane. */
  start(): Pose {
    return poseOn(this.track, 0, this.way.back, { x: 0, y: 0, hx: 0, hy: 0 });
  }
  end() {
    this.yard.streets.turning.delete(this);
    this.yard.streets.letOff(this);
  }
}
