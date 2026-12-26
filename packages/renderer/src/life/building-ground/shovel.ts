/**
 * An excavator (SPEC.md §4 "Building grounds"). Its tracks stay where they are; the rest turns with its
 * arm: down into the ground, up with a full bucket, round to the truck or the heap beside it, and back.
 */
import type { Spot } from '../../fields/land';
import { plus } from '../../fields/way';
import { turnFrom } from '../../math';
import { sample } from '../random';

export const SHOVEL = {
  /** How far from its middle its bucket comes down and how far it draws that in, m, and how high it carries it. */
  reach: [8.2, 5],
  high: 3.4,
  /** How long each of these takes, s: to dig, to lift, to let go, to let it down again. */
  digs: 2.6,
  lifts: 1.2,
  drops: 1.3,
  lowers: 1.1,
  /** How fast it turns, rad/s, and gains speed, a second. */
  turns: 0.75,
  gains: 1.1,
  /** How far to either side it digs, and how far round to the side its heap is, rad. */
  wide: 0.75,
  heap: 1.75,
  /** What one bucket adds to its heap, and how long it rests now and then, s. */
  adds: 0.09,
  rests: [1, 5],
} as const;

/** Where it lets go: how far round, how far off, m, and what then. */
export type Drop = { turn: number; reach: number; high: number; put: () => void };
type Part = 'digs' | 'lifts' | 'out' | 'drops' | 'back' | 'lowers' | 'rests';

export class Shovel {
  facing: number;
  reach: number = SHOVEL.reach[1];
  /** How high its bucket is, m, and whether that is full. */
  up = 0;
  full = false;
  /** The heap beside it, 0-1. */
  heap = 0;
  part: Part = 'rests';
  private speed = 0;
  private since = 0;
  private done = 0;
  private digs: number;
  private to: Drop | undefined;
  private rest = 0;

  constructor(
    readonly seed: number,
    readonly at: Spot,
    /** Which way it digs, radians from east round through south, and on which side its heap is. */
    readonly ahead: number,
    readonly hand: 1 | -1,
  ) {
    this.digs = this.facing = ahead;
    this.heap = 0.3 + 0.5 * sample(seed, 0, 61);
    this.rest = 2 * sample(seed, 0, 62);
  }
  get way(): Spot {
    return [Math.cos(this.facing), Math.sin(this.facing)];
  }
  /** Where its heap is. */
  get beside(): { at: Spot; way: Spot } {
    const turn = this.ahead + this.hand * SHOVEL.heap,
      way: Spot = [Math.cos(turn), Math.sin(turn)];
    return { at: plus(this.at, way, SHOVEL.reach[0] - 0.8), way };
  }
  private dice(tag: number) {
    return sample(this.seed, this.done, tag);
  }
  private becomes(part: Part) {
    this.part = part;
    this.since = 0;
    this.speed = 0;
  }
  /** Turns to there, and says when it is there. */
  private turnsTo(turn: number, dt: number): boolean {
    const { turns, gains } = SHOVEL;
    const left = turnFrom(this.facing, turn);
    const most = Math.min(turns, Math.sqrt(2 * gains * Math.abs(left)));
    this.speed = Math.min(most, this.speed + gains * dt);
    this.facing += Math.sign(left) * Math.min(Math.abs(left), this.speed * dt);
    return Math.abs(left) < 0.02;
  }

  /** `works`: they are at it; it finishes what it is at in any case. `truck`: where one stands to be loaded. */
  step(dt: number, works: boolean, truck?: () => Drop | undefined) {
    this.since += dt;
    const { reach, high, digs, lifts, drops, lowers, adds, heap, rests } = SHOVEL;
    const share = (long: number) => Math.min(1, this.since / long);
    if (this.part === 'rests') {
      if (!works || (this.rest -= dt) > 0) return;
      this.done++;
      this.digs = this.ahead + (2 * this.dice(63) - 1) * SHOVEL.wide;
      this.becomes('back');
    } else if (this.part === 'back') {
      this.up = high;
      this.reach += (reach[0] - this.reach) * Math.min(1, 2 * dt);
      if (this.turnsTo(this.digs, dt)) this.becomes('lowers');
    } else if (this.part === 'lowers') {
      this.up = high * (1 - share(lowers));
      this.reach = reach[0];
      if (share(lowers) === 1) this.becomes('digs');
    } else if (this.part === 'digs') {
      this.reach = reach[0] + (reach[1] - reach[0]) * share(digs);
      this.full = share(digs) > 0.5;
      if (share(digs) === 1) this.becomes('lifts');
    } else if (this.part === 'lifts') {
      this.up = high * share(lifts);
      if (share(lifts) < 1) return;
      this.to = truck?.() ?? {
        ...{ turn: this.ahead + this.hand * heap, reach: reach[0] - 0.8, high: 2.2 },
        // What it piles up is carted off or spread again.
        put: () => (this.heap = this.heap > 0.98 ? 0.55 : this.heap + adds),
      };
      this.becomes('out');
    } else if (this.part === 'out') {
      const to = this.to!;
      this.reach += (to.reach - this.reach) * Math.min(1, 1.6 * dt);
      this.up += (to.high - this.up) * Math.min(1, 1.6 * dt);
      if (this.turnsTo(to.turn, dt)) this.becomes('drops');
    } else {
      if (this.full && share(drops) > 0.45) {
        this.full = false;
        this.to?.put();
      }
      if (share(drops) < 1) return;
      this.to = undefined;
      // Now and then whoever sits in it has a look round.
      this.rest = !works || this.dice(64) < 0.2 ? rests[0] + (rests[1] - rests[0]) * this.dice(65) : 0; // prettier-ignore
      this.becomes('rests');
    }
  }
}
