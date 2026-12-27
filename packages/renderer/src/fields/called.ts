/**
 * What a click has a rice farm do next (SPEC.md §4 "Set off"): water comes in, it is plowed, planted,
 * stands green and then golden, is cut, and its straw burns, whatever the calendar says. The farm begins
 * in the middle of that work, so there is something of it to see at once, and its own clock runs only
 * while its people are at it.
 */
import { sample } from '../life/exhaust';
import { BURN } from './burning';
import {
  isToil,
  plotLook,
  workOf,
  type Farm,
  type FieldStep,
  type Growth,
  type Job,
  type PlotLook,
} from './farms';
import { Front } from './fronts';
import type { Plot } from './land';
import { Look } from './looks';
import type { CropStage } from '@atlas/shared';

/** One after the other, and then from the start. */
export const STEPS = ['water', 'plow', 'plant', 'green', 'gold', 'harvest', 'burn'] as const satisfies readonly FieldStep[]; // prettier-ignore

export const CALLED = {
  /** How long the ground takes to turn into what it is next, s. */
  turns: 2.6,
  /** So many plots of a farm the work is done on by then, and of the straw. */
  done: { work: 2, burn: 1 },
  /** Whoever arrives first says what they have come for, for so long, s. */
  says: 5,
} as const;

/** What a farm that was clicked is at. */
export type Called = {
  step: FieldStep;
  /** How often it was clicked by now. */
  nth: number;
  /** When it was, on the map's clock, s, and how its plots looked. */
  since: number;
  before: readonly Look[];
  /** For how long its people have been at it, s. */
  worked: number;
};

const LOOKS: Readonly<Record<FieldStep, readonly [CropStage, progress: number, Look, Job]>> = {
  water: ['flooded', 0.2, Look.water, 'fill'],
  plow: ['flooded', 0.6, Look.water, 'plow'],
  plant: ['transplanted', 0.3, Look.seedlings, 'plant'],
  green: ['growing', 0.4, Look.green, 'tend'],
  gold: ['ripe', 0.5, Look.gold, 'guard'],
  harvest: ['ripe', 0.9, Look.gold, 'reap'],
  burn: ['harvested', 0.1, Look.stubble, 'burn'],
};
/** What stands there then. */
export function growthAt(step: FieldStep): Growth {
  const [stage, progress, look, job] = LOOKS[step];
  return { plant: 'rice', stage, progress, tone: progress, look, mixed: undefined, chores: [[job, 1, 0, 1]] }; // prettier-ignore
}

/** What comes after what a farm is at. */
export function stepAfter({
  called,
  stage,
  job,
}: Pick<Farm, 'called' | 'stage' | 'job'>): FieldStep {
  const now: FieldStep =
    called?.step ??
    (stage === 'flooded'
      ? job === 'plow'
        ? 'plow'
        : 'water'
      : stage === 'transplanted'
        ? 'plant'
        : stage === 'growing'
          ? 'green'
          : stage === 'ripe'
            ? job === 'reap'
              ? 'harvest'
              : 'gold'
            : stage === 'harvested' && job !== 'burn'
              ? 'harvest'
              : 'burn');
  return STEPS[(STEPS.indexOf(now) + 1) % STEPS.length]!;
}

/** The clock that its work goes by, as `workClock` for any other farm: from the middle of a round on. */
export function calledClock(farm: Farm): number {
  const { called, job, order, seed } = farm,
    { worked } = called!;
  if (job === 'burn') return (Math.min(CALLED.done.burn, order.length - 1) + 0.08) * BURN.seconds + worked; // prettier-ignore
  if (!isToil(job)) return worked;
  const { seconds, walk, rest } = workOf(farm, job);
  const turns = order.length + rest,
    turn = Math.min(CALLED.done.work, order.length - 1);
  return (turns + turn - sample(seed, 0, 7) * turns) * seconds + walk + worked;
}

/** How far its ground has turned into what it is next, 0-1. */
export const turnedInto = ({ since }: Called, clock: number): number =>
  Math.min(1, Math.max(0, (clock - since) / CALLED.turns));

const mostly = ({ before, after, done }: PlotLook) => (done > 0.5 ? after : before);
/** How each plot looks by and large, for whatever comes next. */
export const looksOf = (farm: Farm, time: number | undefined): Look[] =>
  farm.plots.map((plot) => mostly(plotLook(farm, plot, indexOf(farm, plot), time)));
const indexOf = (farm: Farm, plot: Plot) => (farm.job ? farm.order.indexOf(plot) : -1);

/** The same of a plot in between: one character after another turns. */
export function turning(called: Called, plot: Plot, next: PlotLook, share: number): PlotLook {
  const before = called.before[plot.row * 3 + plot.col]!;
  return { ...next, before, after: mostly(next), front: Front.settle, lane: 1, done: share };
}
