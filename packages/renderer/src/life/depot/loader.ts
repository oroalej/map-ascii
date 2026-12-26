/** The excavator of a yard, or its crane: it lifts gravel or reels onto a truck, and else keeps the heap together. */
import type { Spot } from '../../fields/land';
import { less, plus, unit, type Pose } from '../../fields/way';
import { apart } from '../../math';
import { sample } from '../random';
import { ARM } from './haul';

export const LOADS = {
  /** So many buckets of gravel fill a truck, and how long it digs, swings over, empties it and swings back, s. */
  buckets: 4,
  digs: 1.6,
  over: 1.5,
  tips: 0.9,
  back: 1.4,
  /** How far behind its middle a truck has its bed, and how far the edge of the heap is from the middle of that, m. */
  bed: 1.7,
  edge: 2.2,
  /** With no truck there it moves gravel about after so long, s: from and to. */
  rests: [9, 24],
} as const;
const { digs, over, tips, back } = LOADS;
const ROUND = digs + over + tips + back;
const smooth = (share: number) => share * share * (3 - 2 * share);
const share = (at: number, from: number, long: number) =>
  smooth(Math.min(1, Math.max(0, (at - from) / long)));

export class Loader {
  /** Its bucket, how high it is, 0-1, and whether anything is in it. */
  to: Spot;
  high = 0.1;
  full = false;
  /** How many buckets the truck there has by now. */
  given = 0;
  private readonly foot: Spot;
  private readonly heap: Spot;
  private at = 0;
  private wait: number;
  private turns = 0;
  /** What it empties its bucket over. */
  private over: Spot | undefined;
  private onto = false;

  constructor(
    readonly pose: Pose,
    heap: Spot,
    private readonly seed: number,
    /** How many times it goes to and fro for a truck. */
    private readonly goes: number,
  ) {
    this.foot = plus(pose.at, pose.way, ARM.foot);
    this.heap = plus(heap, unit(less(pose.at, heap)), LOADS.edge);
    this.to = this.heap;
    this.wait = this.rest();
  }
  private rest() {
    const [least, most] = LOADS.rests;
    return least + (most - least) * sample(this.seed, this.turns, 51);
  }
  /** Whether it digs, swings or empties its bucket. */
  get busy() {
    return !!this.over;
  }
  /** `truck`: who stands there to be loaded; `works`: somebody is on it. True once that one is full. */
  step(dt: number, truck: Pose | undefined, works: boolean): boolean {
    if (!truck) this.given = 0;
    if (!this.over) {
      if (truck && this.given >= this.goes) return true;
      if (!truck && (!works || (this.wait -= dt) > 0)) return false;
      this.at = 0;
      this.turns++;
      this.wait = this.rest();
      // Back onto the heap, a little to the side.
      const aside = less(this.heap, this.foot),
        by = sample(this.seed, this.turns, 52) < 0.5 ? 2 : -2;
      this.onto = !!truck;
      this.over = truck
        ? plus(truck.at, truck.way, -LOADS.bed)
        : plus(this.heap, unit([-aside[1], aside[0]]), by);
    }
    const was = this.at;
    this.at += dt;
    const emptied = digs + over + tips / 2;
    if (truck && this.onto && was < emptied && this.at >= emptied) this.given++;
    this.full = this.at > digs * 0.6 && this.at < emptied;
    this.swing(share(this.at, digs, over) - share(this.at, digs + over + tips, back));
    if (this.at >= ROUND) this.over = undefined;
    return false;
  }
  /** So far over from the heap to where it empties its bucket: round its foot, and up on the way. */
  private swing(far: number) {
    const { foot, heap } = this,
      goal = this.over!;
    const [from, to] = [less(heap, foot), less(goal, foot)];
    const start = Math.atan2(from[1], from[0]);
    const by = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
    // It pulls the bucket toward it as it digs.
    const pull = 0.8 * Math.sin(Math.PI * Math.min(1, this.at / digs));
    const [near, wide] = [apart(foot, heap) - (far ? 0 : pull), apart(foot, goal)];
    const [angle, reach] = [start + by * far, near + (wide - near) * far];
    this.to = plus(foot, [Math.cos(angle), Math.sin(angle)], reach);
    this.high = 0.1 + 0.9 * Math.min(1, 2.4 * far);
  }
}
