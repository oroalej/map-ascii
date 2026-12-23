/**
 * What goes on at each farm (SPEC.md §4 "Rice plots"): how far its rice is, what work there is to do,
 * and how each of its plots looks in the middle of it. The city's calendar says when most plant; the
 * pack's `stagger` how many keep to dates of their own. The work itself goes round by shared seconds,
 * so everyone who looks at a farm at the same moment sees the same row of people at the same place.
 *
 * Nothing in here moves by itself: a farm at a moment is a sum over its seed and the clock.
 */
import {
  cropStageAt,
  epochDay,
  type ClimateConfig,
  type CropNow,
  type CropStage,
} from '@atlas/shared';
import { sample } from '../life/exhaust';
import { Front, type Corner } from './fronts';
import { farmShape, inFarm, type FarmShape, type Plot, type Spot } from './land';

/** What a paddy is covered with (shader.ts draws each). */
export const Look = {
  /** Fallow: cracked earth and weeds. */
  dry: 0,
  /** Under water, with nothing in it yet. */
  water: 1,
  /** Soaked and trodden, before the plow. */
  soaked: 2,
  /** Turned over: dark furrows. */
  mud: 3,
  /** Freshly planted: green dots in the water. */
  seedlings: 4,
  green: 5,
  gold: 6,
  /** Cut. */
  stubble: 7,
} as const;
export type Look = (typeof Look)[keyof typeof Look];

/** A plot at a moment: `after` where the work has been, and `before` where it has yet to come. */
export type PlotLook = {
  before: Look;
  after: Look;
  front: Front;
  corner: Corner;
  /** How wide a lane of the work is, m. */
  lane: number;
  done: number;
};

export const JOBS = ['fill', 'plow', 'plant', 'reap', 'guard', 'herd', 'burn'] as const;
export type Job = (typeof JOBS)[number];
type Work = {
  front: Front;
  before: Look;
  after: Look;
  /** How long a plot takes, s, and of that how long they walk there from the last one. */
  seconds: number;
  walk: number;
  /** How many times as long as a plot they rest after the last one, while the farm starts over. */
  rest: number;
  lane: number;
};
/** The work that changes the ground: plot after plot, and then from the start. */
export const WORK = {
  fill: { front: Front.flow, before: Look.dry, after: Look.water, seconds: 100, walk: 14, rest: 4, lane: 1 }, // prettier-ignore
  plow: { front: Front.lanes, before: Look.soaked, after: Look.mud, seconds: 900, walk: 50, rest: 1, lane: 2 }, // prettier-ignore
  plant: { front: Front.lanes, before: Look.water, after: Look.seedlings, seconds: 1080, walk: 60, rest: 1, lane: 8 }, // prettier-ignore
  reap: { front: Front.lanes, before: Look.gold, after: Look.stubble, seconds: 840, walk: 50, rest: 1, lane: 6 }, // prettier-ignore
} as const satisfies Partial<Record<Job, Work>>;
export type Toil = keyof typeof WORK;
export const isToil = (job: Job | undefined): job is Toil => job !== undefined && job in WORK;

/** What there may be to do at each stage, for how many of the farms, and how far into it, 0-1. */
const CHORES: Readonly<
  Record<CropStage, readonly (readonly [job: Job, share: number, from: number, to: number])[]>
> = {
  fallow: [],
  flooded: [
    ['fill', 0.45, 0, 1],
    ['plow', 0.55, 0, 1],
  ],
  transplanted: [['plant', 0.75, 0, 0.8]],
  growing: [],
  ripe: [
    ['guard', 0.5, 0, 1],
    ['reap', 0.4, 0.3, 1],
  ],
  harvested: [
    ['herd', 0.4, 0, 0.9],
    ['burn', 0.25, 0.05, 0.8],
  ],
};
/** What a farm looks like at each stage while nobody works there. */
const LOOKS: Readonly<Record<CropStage, Look>> = {
  fallow: Look.dry,
  flooded: Look.water,
  transplanted: Look.seedlings,
  growing: Look.green,
  ripe: Look.gold,
  harvested: Look.stubble,
};
/** From which minute of the day to which there are people out in the fields, and how evenly they come. */
export const WORKDAY = { from: 5.75 * 60, to: 17.75 * 60, spread: 25 } as const;
/** Fewer plots than this of a farm on real farmland, and nobody works it. */
const LEAST: Readonly<Record<Job, number>> = {
  fill: 2,
  plow: 1,
  plant: 1,
  reap: 1,
  guard: 1,
  herd: 5,
  burn: 1,
};

/** Between the edges of a plot and where its cover is looked at, as shares of it. */
const LOOKED = [0.08, 0.36, 0.64, 0.92];

export type Farm = FarmShape & {
  /** One of its own among all there are, the same on every visit. */
  key: number;
  crop: CropNow;
  look: Look;
  job: Job | undefined;
  /** Its plots on real farmland, in the order they are worked: along one row and back the other. */
  order: readonly Plot[];
};

export type Calendar = { crops: ClimateConfig['crops']; year: number; dayOfYear: number };
/** How many days a farm is ahead of the city's calendar, or behind it. */
export function farmDays(seed: number, stagger: { days: number; offSeason: number } | undefined) {
  if (!stagger) return 0;
  const own = sample(seed, 1, 5);
  if (sample(seed, 0, 5) < stagger.offSeason) return Math.round((own - 0.5) * 364);
  return Math.round((own - sample(seed, 2, 5)) * stagger.days);
}

/** Which job, if any, a farm at this stage has. */
export function jobOf(seed: number, { stage, progress }: CropNow): Job | undefined {
  let dice = sample(seed, 0, 6);
  for (const [job, share, from, to] of CHORES[stage]) {
    if (dice < share) return progress >= from && progress <= to ? job : undefined;
    dice -= share;
  }
  return undefined;
}

/** What the clock says a farm's people are at. */
export type Shift = {
  /** Which of the farm's `order` they are at, or were last if they rest. */
  turn: number;
  /** Seconds since they left the last plot for this one, and how far this one is done, 0-1. */
  since: number;
  done: number;
  /** They rest: how far through it they are, 0-1. */
  rests?: number;
};
/** How long a farm of so many plots goes round, s. */
export const roundOf = (job: Toil, plots: number) => (plots + WORK[job].rest) * WORK[job].seconds;
export function shiftOf(
  { seed, order }: Pick<Farm, 'seed' | 'order'>,
  job: Toil,
  time: number,
): Shift {
  const { seconds, walk, rest } = WORK[job];
  const turns = order.length + rest;
  const at = (((time / seconds + sample(seed, 0, 7) * turns) % turns) + turns) % turns;
  const turn = Math.min(order.length - 1, Math.floor(at));
  if (at >= order.length)
    return { turn, since: seconds, done: 1, rests: (at - order.length) / rest };
  const since = (at - turn) * seconds;
  return { turn, since, done: Math.max(0, (since - walk) / (seconds - walk)) };
}

/** From which end and side of a plot its work starts: water from the ditch between the rows. */
export const cornerOf = (job: Toil, { row, own }: Plot): Corner =>
  job === 'fill' ? [row === 1, row === 0] : [row === 1, own < 0.5];

/** While they rest, when a plot starts to turn back into what it was, and for how long, as shares. */
const FORGETS = { from: 0.1, spread: 0.35, takes: 0.5 } as const;

/** How the plot at `index` of a farm's order looks; without a `time`, as before anyone came. */
export function plotLook(
  farm: Farm,
  plot: Plot,
  index: number,
  time: number | undefined,
): PlotLook {
  const still = { before: farm.look, after: farm.look, front: Front.none, corner: [false, false], lane: 1, done: 0 } as const; // prettier-ignore
  const { job } = farm;
  if (!isToil(job) || index < 0) return still;
  const { before, after, front, lane } = WORK[job];
  if (time === undefined) return { ...still, before, after: before };
  const { turn, done, rests } = shiftOf(farm, job, time);
  const corner = cornerOf(job, plot);
  if (rests === undefined)
    return index === turn
      ? { before, after, front, corner, lane, done }
      : { ...still, before, after, done: +(index < turn) };
  const back = (rests - FORGETS.from - FORGETS.spread * plot.own) / FORGETS.takes;
  // What comes back does it a character at a time.
  return { before: after, after: before, front: Front.settle, corner, lane, done: Math.min(1, Math.max(0, back)) }; // prettier-ignore
}

/** Whether the people of a farm are out at this minute of the day. */
export function atWork(seed: number, minutes: number): boolean {
  const off = (sample(seed, 0, 8) - 0.5) * 2 * WORKDAY.spread;
  return minutes >= WORKDAY.from + off && minutes < WORKDAY.to + off;
}

/** The farms there are, each worked out once a day, and again when more of the map has come in. */
export class Farms {
  private shapes = new Map<number, FarmShape>();
  private farms = new Map<number, Farm>();
  private crops = new Map<number, CropNow>();
  private day = NaN;

  /** `offMap` says of a place whether it is farmland, or undefined where nothing is known yet. */
  constructor(
    private stagger: { days: number; offSeason: number } | undefined,
    private covered: (farm: FarmShape, at: Spot) => boolean | undefined,
  ) {}

  /** Forgets which plots are on farmland. */
  recover(covered: (farm: FarmShape, at: Spot) => boolean | undefined) {
    this.covered = covered;
    this.farms.clear();
  }
  /** The city's date, and what grows there when. */
  update({ crops, year, dayOfYear }: Calendar) {
    const day = epochDay(year, 1, 1) + dayOfYear;
    if (day === this.day) return;
    this.day = day;
    this.farms.clear();
    this.crops.clear();
    this.cropOn = (days) => {
      let crop = this.crops.get(days);
      if (!crop) this.crops.set(days, (crop = cropStageAt(crops, year, dayOfYear + days)!));
      return crop;
    };
  }
  private cropOn: (days: number) => CropNow = () => ({ stage: 'growing', progress: 0.5 });

  at(i: number, j: number, half: 0 | 1): Farm {
    const key = ((i + 32768) * 65536 + (j + 32768)) * 2 + half;
    const known = this.farms.get(key);
    if (known) return known;
    let shape = this.shapes.get(key);
    if (!shape) this.shapes.set(key, (shape = farmShape([i, j], half)));
    const crop = this.cropOn(farmDays(shape.seed, this.stagger));
    const mapped = (plot: Plot) => {
      let on = 0;
      for (const x of LOOKED)
        for (const y of LOOKED) {
          const at = [plot.at[0] + plot.size[0] * x, plot.at[1] + plot.size[1] * y] as const;
          // Where nothing has come in yet the plain goes on, more likely than not.
          if (this.covered(shape, at) !== false) on++;
        }
      return on >= LOOKED.length ** 2 * 0.8;
    };
    const order = [0, 1, 2, 5, 4, 3].map((at) => shape.plots[at]!).filter(mapped);
    let job = jobOf(shape.seed, crop);
    if (job && order.length < LEAST[job]) job = undefined;
    const farm: Farm = { ...shape, key, crop, look: LOOKS[crop.stage], job, order };
    this.farms.set(key, farm);
    return farm;
  }
}

/** The middle of a farm, on the land. */
export const middleOf = (farm: FarmShape): Spot => inFarm(farm, [64, 32]);
