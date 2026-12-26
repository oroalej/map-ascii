/**
 * The bulldozers of a landfill: one pushes what the trucks have tipped back over the face and rolls
 * it flat, the other pushes earth across the pit. They turn on the spot, on their tracks.
 */
import type { Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { apart, clamp } from '../../math';
import { sample } from '../random';
import { VEHICLES } from '../vehicles';
import { YARD, type Pad, type Yard } from './yard';

export const DOZES = {
  /** m/s, and rad/s. */
  pushes: 1.1,
  drives: 1.7,
  backs: 2.1,
  turns: 0.75,
  picksUp: 0.9,
  /** Seconds between two things. */
  rests: [0.8, 3.5],
  /** So far behind the face it drives from one pad to the next, m, and so far it pushes a heap there. */
  row: 8.5,
  far: 19,
  /** So far before the face it stands to push one, and so far beside it it goes round it, m. */
  before: 4.6,
  round: 5.6,
  /** A heap is worth it from so much on. */
  least: 0.35,
} as const;
const HALF = VEHICLES.bulldozer.length / 2;
/** Before the blade the middle of a heap is so far off, m. */
export const BLADE = HALF + 1.4;

export type Load = { at: Spot; amount: number };
export type Task = Generator<void, void, void>;

export abstract class Dozer {
  at: Spot;
  /** Which way it faces, radians from east round through south. */
  facing: number;
  /** What it does right now. */
  goes: 'ahead' | 'back' | 'turns' | undefined;
  /** What it has before its blade. */
  load: Load | undefined;
  protected dt = 0;
  private v = 0;
  private rolls = 0;
  private task: Task | undefined;

  constructor(
    readonly seed: number,
    at: Spot,
    facing: number,
  ) {
    this.at = at;
    this.facing = facing;
  }
  get way(): Spot {
    return [Math.cos(this.facing), Math.sin(this.facing)];
  }
  /** `works`: it is within the hours; it finishes what it is at in any case. */
  step(dt: number, works: boolean) {
    this.dt = dt;
    this.goes = undefined;
    this.task ??= works ? this.does() : undefined;
    if (this.task?.next().done) this.task = undefined;
  }
  protected abstract does(): Task;

  protected roll(least: number, most: number) {
    return least + (most - least) * sample(this.seed, this.rolls++, 41);
  }
  protected *rests(seconds = this.roll(...DOZES.rests)): Task {
    for (let left = seconds; left > 0; left -= this.dt) yield;
  }
  private *turnsTo(facing: number): Task {
    for (;;) {
      const by = Math.atan2(Math.sin(facing - this.facing), Math.cos(facing - this.facing));
      const most = DOZES.turns * this.dt;
      this.facing += clamp(by, -most, most);
      if (Math.abs(by) <= most) return;
      this.goes = 'turns';
      yield;
    }
  }
  /** Straight to a place, nose or tail first; `each` hears how far it has come, m. */
  protected *drivesTo(to: Spot, pace: number, back = false, each?: (gone: number) => void): Task {
    const from = this.at,
      far = apart(from, to);
    if (far < 0.1) return;
    const on = unit(less(to, from));
    yield* this.turnsTo(Math.atan2(on[1], on[0]) + (back ? Math.PI : 0));
    this.v = 0;
    for (let gone = 0; gone < far;) {
      const left = far - gone;
      this.v = Math.min(pace, this.v + DOZES.picksUp * this.dt, Math.max(0.1, Math.sqrt(2 * DOZES.picksUp * left))); // prettier-ignore
      gone = Math.min(far, gone + this.v * this.dt);
      this.at = plus(from, on, gone);
      this.goes = back ? 'back' : 'ahead';
      each?.(gone);
      yield;
    }
  }
}

/** The one at the face. */
export class Spreader extends Dozer {
  constructor(
    seed: number,
    private readonly yard: Yard,
  ) {
    const { into, wide } = yard;
    super(seed, yard.at(wide * 0.7, DOZES.row), Math.atan2(into[1], into[0]));
  }
  protected *does(): Task {
    const [pad] = this.yard.pads
      .filter(({ heap, kept }) => heap >= DOZES.least && !kept)
      .sort((a, b) => b.heap - a.heap);
    yield* pad ? this.clears(pad) : this.flattens();
    yield* this.rests();
  }
  /** Round a heap, and over the face with it. */
  private *clears(pad: Pad): Task {
    const { yard } = this,
      { row, before, round, far, pushes, drives, backs } = DOZES;
    pad.kept = this;
    // Round it on the side where there is more room.
    const aside = pad.along + (pad.along > yard.wide / 2 ? -round : round);
    yield* this.drivesTo(yard.at(aside, row), drives);
    yield* this.drivesTo(yard.at(aside, -before), drives);
    yield* this.drivesTo(yard.at(pad.along, -before), drives);
    const heap = pad.heap;
    yield* this.drivesTo(yard.at(pad.along, far), pushes, false, (gone) => {
      const deep = gone - before + BLADE;
      if (deep < HEAP.deep) return;
      pad.heap = 0;
      const amount = heap * clamp((far + BLADE - deep) / (far - 4), 0, 1);
      this.load = amount > 0.08 ? { at: yard.at(pad.along, deep), amount } : undefined;
    });
    this.load = undefined;
    pad.heap = 0;
    pad.kept = undefined;
    yield* this.drivesTo(yard.at(pad.along, row), backs, true);
  }
  /** Back and forth over what lies there, to press it down. */
  private *flattens(): Task {
    const { yard } = this,
      { row, drives, backs } = DOZES,
      { edge } = YARD;
    const along = this.roll(edge, yard.wide - edge),
      deep = yard.landfill.deep - edge;
    yield* this.drivesTo(yard.at(along, row), drives);
    yield* this.drivesTo(yard.at(along, deep), drives * 0.8);
    yield* this.rests(0.7);
    yield* this.drivesTo(yard.at(along, row), backs, true);
  }
}
/** Where a truck's load lies: its middle so far behind the face, m. */
export const HEAP = { deep: 1.9, long: 4.4, wide: 4.2 } as const;

/** The one in the pit. */
export class Digger extends Dozer {
  constructor(
    seed: number,
    private readonly from: Spot,
    private readonly to: Spot,
  ) {
    const on = less(to, from);
    super(seed, from, Math.atan2(on[1], on[0]));
  }
  protected *does(): Task {
    const { from, to } = this,
      on = unit(less(to, from)),
      far = apart(from, to);
    const lane = (by: number): Spot => plus([0, 0], [-on[1], on[0]], by);
    // The earth it loosens grows before its blade, and is left where it stops.
    const [ends, side] = [far * this.roll(0.75, 1), this.roll(-4, 4)];
    yield* this.drivesTo(plus(plus(from, on, ends), lane(side)), DOZES.pushes, false, (gone) => {
      const amount = Math.min(1, gone / 14, (ends - gone) / 5);
      this.load = amount > 0.08 ? { at: plus(this.at, this.way, BLADE), amount } : undefined;
    });
    this.load = undefined;
    yield* this.rests(0.8);
    yield* this.drivesTo(plus(from, lane(this.roll(-4, 4))), DOZES.backs, true);
    yield* this.rests();
  }
}
