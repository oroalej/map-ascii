/**
 * What goes on at each farm (SPEC.md §4 "Rice plots"): how far its rice is, what work there is to do,
 * and how each of its plots looks in the middle of it. The city's calendar says when most plant; the
 * pack's `stagger` how many keep to dates of their own. The work itself goes round by shared seconds,
 * so everyone who looks at a farm at the same moment sees the same row of people at the same place.
 *
 * Nothing in here moves by itself: a farm at a moment is a sum over its seed and the clock.
 */
import {
  epochDay,
  stageAt,
  utilitySeed,
  type ClimateConfig,
  type CropStage,
  type FieldCropConfig,
  type FieldPlant,
  type FieldStage,
  type UplandConfig,
  type UplandPlant,
} from '@atlas/shared';
import { sample } from '../life/exhaust';
import { burningOn, burnLook } from './burning';
import { growthAt, turnedInto, type Called } from './called';
import { Front, lanesOf, WHOLE, type Corner } from './fronts';
import {
  apart,
  farmShape,
  inFarm,
  meet,
  type Box,
  type FarmShape,
  type Ground,
  type Plot,
  type Spot,
} from './land';
import { BLOCK, blockKey, FieldLay, OPEN, type Block } from './lay';
import { Look } from './looks';
import { sownOn } from './strips';

export { Look };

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

export const JOBS = [
  'fill',
  'plow',
  'plant',
  'reap',
  'guard',
  'herd',
  'burn',
  /** Ears of corn off their stalks, and cane. */
  'pick',
  'cut',
  /** Cattle on their grass, and somebody among the vegetables. */
  'graze',
  'tend',
] as const;
export type Job = (typeof JOBS)[number];
export type Work = {
  front: Front;
  before: Look;
  after: Look;
  /** How long a plot takes, s, and of that how long they walk there from the last one. */
  seconds: number;
  walk: number;
  /** How many times as long as a plot they rest after the last one, while the farm starts over. */
  rest: number;
  lane: number;
  /** At the end of each lane but the last it stands still for so long, s, while they get to the next. */
  turn?: number;
};
/** The work that changes the ground: plot after plot, and then from the start. */
export const WORK = {
  fill: { front: Front.flow, before: Look.dry, after: Look.water, seconds: 90, walk: 14, rest: 4, lane: 1 }, // prettier-ignore
  plow: { front: Front.lanes, before: Look.soaked, after: Look.mud, seconds: 640, walk: 50, rest: 1, lane: 2 }, // prettier-ignore
  plant: { front: Front.lanes, before: Look.water, after: Look.seedlings, seconds: 755, walk: 65, rest: 1, lane: 8, turn: 10 }, // prettier-ignore
  reap: { front: Front.lanes, before: Look.gold, after: Look.stubble, seconds: 700, walk: 70, rest: 1, lane: 6, turn: 7 }, // prettier-ignore
  pick: { front: Front.lanes, before: Look.tassels, after: Look.stalks, seconds: 640, walk: 70, rest: 1, lane: 6, turn: 7 }, // prettier-ignore
  cut: { front: Front.lanes, before: Look.plumes, after: Look.trash, seconds: 920, walk: 70, rest: 1, lane: 5, turn: 6 }, // prettier-ignore
  /** All of them side by side, and never at rest: a plot grows back while they are on the others. */
  graze: { front: Front.lanes, before: Look.pasture, after: Look.grazed, seconds: 1500, walk: 60, rest: 0, lane: WHOLE }, // prettier-ignore
} as const satisfies Partial<Record<Job, Work>>;
export type Toil = keyof typeof WORK;
export const isToil = (job: Job | undefined): job is Toil => job !== undefined && job in WORK;
/** On a long strip each of its pieces is twice as long, and dry: nobody lets water in before the plow. */
const longer = <W extends Work>(work: W): Work => ({ ...work, seconds: 2 * work.seconds, walk: 2 * work.walk }); // prettier-ignore
const STRIP_WORK: Readonly<Record<Toil, Work>> = {
  ...WORK,
  plow: { ...longer(WORK.plow), before: Look.stalks, after: Look.ridges },
  pick: longer(WORK.pick),
  cut: longer(WORK.cut),
};
/** The same for a farm: how long it takes there, and what it makes of what. */
export const workOf = ({ strips }: Pick<FarmShape, 'strips'>, job: Toil): Work =>
  strips ? STRIP_WORK[job] : WORK[job];

/** What a farm grows. */
export type Plant = 'rice' | FieldPlant | 'mixed' | 'vegetables' | 'grass';
type Chore = readonly [job: Job, share: number, from: number, to: number];
/** What there may be to do at each stage, for how many of the farms, and how far into it, 0-1. */
const CHORES: Readonly<Record<CropStage, readonly Chore[]>> = {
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
    ['herd', 0.6, 0, 0.9],
    ['burn', 0.25, 0.05, 0.62],
  ],
};
/**
 * A farm that burns its straw does so plot after plot, from one to another share of the time after
 * the harvest, and so much of it later a plot is green again.
 */
const BLACK = { from: 0.12, to: 0.62, greens: 0.33, fallow: 0.5 } as const;
/** How many times a year a bed of vegetables is planted. */
const ROUNDS = 4;
/** Along one row of plots and back the other. */
const ORDER = [0, 1, 2, 5, 4, 3] as const;
const FIELD_CHORES: Readonly<Record<FieldPlant, Partial<Record<FieldStage, readonly Chore[]>>>> = {
  corn: { ripe: [['pick', 0.6, 0.5, 1]] },
  // It stands in flower for months before anybody comes to cut it.
  sugarcane: { ripe: [['cut', 0.8, 0.75, 1]] },
};
/** What a click has one do next (called.ts). */
export type FieldStep = 'water' | 'plow' | 'plant' | 'green' | 'gold' | 'harvest' | 'burn';
/** What a farm looks like at each stage while nobody works there. */
const LOOKS: Readonly<Record<CropStage, Look>> = {
  fallow: Look.dry,
  flooded: Look.water,
  transplanted: Look.seedlings,
  growing: Look.green,
  ripe: Look.gold,
  harvested: Look.stubble,
};
const FIELD_LOOKS: Readonly<Record<FieldPlant, Readonly<Record<FieldStage, Look>>>> = {
  corn: {
    bare: Look.ridges,
    sprouting: Look.corn,
    growing: Look.corn,
    ripe: Look.tassels,
    cut: Look.stalks,
  },
  sugarcane: {
    bare: Look.ridges,
    sprouting: Look.cane,
    growing: Look.cane,
    ripe: Look.plumes,
    cut: Look.trash,
  },
};
/** Of what grows up through two stages, how far up it is by the end of the first: 0-1. */
const SPROUTS = 0.3;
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
  pick: 1,
  cut: 1,
  graze: 3,
  tend: 1,
};

/** Between the edges of a plot and where its cover is looked at, as shares of it. */
const LOOKED = [0.08, 0.36, 0.64, 0.92];

export type Farm = FarmShape & {
  /** One of its own among all there are, the same on every visit, but for what a click has it do. */
  key: number;
  called?: Called | undefined;
  plant: Plant;
  stage: CropStage | FieldStage;
  /** How far through that it is, and how far its look has come, 0-1. */
  progress: number;
  tone: number;
  look: Look;
  /** Of a farm with a bit of everything, what is on each of its plots. */
  mixed: readonly Look[] | undefined;
  /** How far along each of those is, where that is not by dice of their own. */
  tones?: readonly number[] | undefined;
  /** Of two strips the one that `plant` to `job` are of, as somebody works on no more than one. */
  row?: 0 | 1;
  job: Job | undefined;
  /** Its plots on real farmland, in the order they are worked: along one row and back the other. */
  order: readonly Plot[];
  /** Those besides on real farmland that nobody works, while somebody works the strip beside them. */
  idle?: readonly Plot[] | undefined;
};

export type Calendar = { crops: ClimateConfig['crops']; year: number; dayOfYear: number };
/** How many days a farm is ahead of the city's calendar, or behind it. */
export function farmDays(
  farm: FarmShape,
  stagger: { days: number; offSeason: number } | undefined,
) {
  if (!stagger) return 0;
  const { seed } = farm;
  if (sample(seed, 0, 5) < stagger.offSeason) return Math.round((apart(farm, 0) - 0.5) * 364);
  const own = sample(seed, 1, 5);
  return Math.round((own - sample(seed, 2, 5)) * stagger.days);
}

export type Growth = Pick<
  Farm,
  'plant' | 'stage' | 'progress' | 'tone' | 'look' | 'mixed' | 'tones' | 'row'
> & {
  /** What there may be to do there (`jobOf`). */
  chores: readonly Chore[] | undefined;
};
/** Whether a farm is within some bounds of the map. */
export type Lies = (farm: FarmShape, bounds: readonly number[]) => boolean;
/**
 * How far each calendar is on the days asked for: a whole plain of farms asks for the same few hundred,
 * and each answer takes a dozen dates.
 */
const stages = new WeakMap<object, Map<number, { stage: string; progress: number }>>();
function stageOn<Stage extends string>(
  calendar: readonly { from: string; stage: Stage }[],
  year: number,
  dayOfYear: number,
): { stage: Stage; progress: number } {
  let known = stages.get(calendar);
  if (!known)
    stages.set(calendar, (known = new Map<number, { stage: string; progress: number }>()));
  const day = epochDay(year, 1, 1) + dayOfYear;
  let on = known.get(day);
  if (!on) known.set(day, (on = stageAt(calendar, year, dayOfYear)));
  return on as { stage: Stage; progress: number };
}
/** What a farm grows and how far that is on a day of the city's calendar. */
export function growthOf(shape: FarmShape, calendar: Calendar, lies: Lies): Growth {
  const { crops, year, dayOfYear } = calendar;
  const grown = ({ plant, calendar: own }: FieldCropConfig, days: number): Growth => {
    const { stage, progress } = stageOn(own, year, dayOfYear + days);
    const tone =
      stage === 'sprouting'
        ? progress * SPROUTS
        : stage === 'growing'
          ? SPROUTS + progress * (1 - SPROUTS)
          : progress;
    const [look, chores] = [FIELD_LOOKS[plant][stage], FIELD_CHORES[plant][stage]];
    return { plant, stage, progress, tone, look, mixed: undefined, chores };
  };
  if (shape.strips && crops?.strips) {
    const [one, other] = ([0, 1] as const).map((row) => sownOn(shape.seed, row, calendar, grown)) as [Growth, Growth]; // prettier-ignore
    if (shape.strips === 'one') return one;
    const row = jobOf(shape, one.chores, one.progress) ? 0 : 1;
    const ofBoth = <T>(says: (growth: Growth) => T) => [one, other].flatMap((growth) => Array.from({ length: 3 }, () => says(growth))); // prettier-ignore
    return { ...[one, other][row]!, row, mixed: ofBoth(({ look }) => look), tones: ofBoth(({ tone }) => tone) }; // prettier-ignore
  }
  const plain = { stage: 'growing', progress: 0, tone: dayOfYear / 365, mixed: undefined } as const;
  const { gardens, pastures } = crops ?? {};
  if (gardens && besideWater(shape) && sample(shape.seed, 0, 16) < gardens.share)
    return { ...plain, plant: 'vegetables', look: Look.beds, chores: [['tend', 0.7, 0, 1]] };
  const upland = crops?.upland && mixOf(shape, crops.upland, lies);
  if (upland)
    return { ...plain, plant: 'mixed', look: upland[0]!, mixed: upland, chores: undefined };
  const grass = pastures?.areas.find(({ bounds }) => !bounds || lies(shape, bounds));
  if (grass && sample(shape.seed, 0, 17) < grass.share)
    return { ...plain, plant: 'grass', look: Look.pasture, chores: [['graze', 1, 0, 1]] };
  // Whole blocks of them, as whoever grows it has neighbors who do.
  let dice = sample(utilitySeed(`crops:${shape.block.join('/')}`), 0, 1);
  for (const crop of crops?.others ?? []) {
    const area = crop.areas.find(({ bounds }) => !bounds || lies(shape, bounds));
    if (!area || (dice -= area.share) >= 0) continue;
    return grown(crop, farmDays(shape, crop.stagger));
  }
  const days = farmDays(shape, crops?.rice?.stagger);
  const { stage, progress } = stageOn(crops!.rice!.calendar, year, dayOfYear + days);
  const chores = CHORES[stage];
  return {
    plant: 'rice',
    stage,
    progress,
    tone: progress,
    look: LOOKS[stage],
    mixed: undefined,
    ...((stage === 'harvested' || stage === 'fallow') && blackOf(shape, stage, progress)),
    chores,
  };
}
/** It lies right on a river or a creek, with one of its sides: not past the end of it, where its strip goes on. */
function besideWater({ lay, block: [strip, i, j], half, turned }: FarmShape): boolean {
  if (j || strip === OPEN || !(turned || half === 0)) return false;
  const { water, length } = lay.lines[strip >> 1]!;
  const middle = lay.startOf(strip, i) + BLOCK / 2;
  return water && middle > 0 && middle < length;
}
/** What a farm that burns its straw looks like after the harvest: black, and then green again. */
function blackOf(shape: FarmShape, stage: 'harvested' | 'fallow', progress: number) {
  const { from, to, greens, fallow } = BLACK;
  const burns = jobOf(shape, CHORES.harvested, (from + to) / 2) === 'burn';
  if (!burns || (stage === 'fallow' && progress > fallow)) return undefined;
  const since = shape.plots.map(
    (_, i) =>
      (progress - from - ((to - from) * ORDER.indexOf(i as 0)) / (ORDER.length - 1)) / greens,
  );
  if (stage === 'fallow') since.fill(1);
  return {
    mixed: since.map((at) => (at < 0 ? LOOKS.harvested : Look.burnt)),
    tones: since.map((at) => (at < 0 ? progress : Math.min(1, at))),
  };
}

const UPLAND_LOOKS: Readonly<Record<UplandPlant, Look>> = {
  cassava: Look.cassava,
  camote: Look.camote,
  abaca: Look.abaca,
  coconut: Look.coconut,
};
/** What is on the plots of a farm that grows a bit of everything, if it is one. */
function mixOf(shape: FarmShape, { areas, plants }: UplandConfig, lies: Lies) {
  const area = areas.find(({ bounds }) => !bounds || lies(shape, bounds));
  if (!area || sample(shape.seed, 0, 14) >= area.share) return undefined;
  const kinds = Object.entries(plants) as [UplandPlant, number][];
  const all = kinds.reduce((sum, [, weight]) => sum + weight, 0);
  return shape.plots.map((_, i) => {
    let dice = sample(shape.seed, i, 15) * all;
    const [kind] = kinds.find(([, weight]) => (dice -= weight) < 0) ?? kinds[0]!;
    return UPLAND_LOOKS[kind];
  });
}
/** What covers one of its plots while nobody works there. */
export const coverOf = (farm: Farm, plot: Plot): Look =>
  plot === farm.home ? Look.yard : (farm.mixed?.[plot.row * 3 + plot.col] ?? farm.look);
/** How far along a plot is, 0-1: what is planted at any time of the year has a date of its own. */
export function toneOf(farm: Farm, plot: Plot): number {
  const own = farm.tones?.[plot.row * 3 + plot.col];
  if (own !== undefined) return own;
  if (!farm.mixed && farm.look !== Look.beds) return farm.tone;
  const at = farm.look === Look.beds ? ROUNDS * farm.tone + plot.own : farm.tone + 7 * plot.own;
  return at - Math.floor(at);
}

/** Which of the chores of its stage, if any, a farm has to do. */
export function jobOf(
  farm: FarmShape,
  chores: readonly Chore[] = [],
  progress: number,
): Job | undefined {
  let dice = apart(farm, 1);
  for (const [job, share, from, to] of chores) {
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
/**
 * How many lanes a plot of such a size has, how long each takes, s, and how long they then have to get
 * to the next one (`Work.turn`), s. The first begins `walk` s after they left the last plot.
 */
export function laneTimes(
  { seconds, walk, lane, turn = 0 }: Work,
  size: Spot,
): { count: number; takes: number; turn: number } {
  const { count } = lanesOf(size, lane);
  return { count, takes: (seconds - walk - (count - 1) * turn) / count, turn };
}
/** How far a plot is, 0-1, so many s after its first lane began: it goes on only while they are in one. */
function doneAfter(work: Work, size: Spot, worked: number): number {
  const { count, takes, turn } = laneTimes(work, size);
  const lane = Math.min(count - 1, Math.floor(worked / (takes + turn)));
  const along = (worked - lane * (takes + turn)) / takes;
  return (lane + Math.min(1, Math.max(0, along))) / count;
}
export function shiftOf(
  farm: Pick<Farm, 'seed' | 'order' | 'strips'>,
  job: Toil,
  time: number,
): Shift {
  const { seed, order } = farm;
  const work = workOf(farm, job);
  const { seconds, walk, rest } = work;
  const turns = order.length + rest;
  const at = (((time / seconds + sample(seed, 0, 7) * turns) % turns) + turns) % turns;
  const turn = Math.min(order.length - 1, Math.floor(at));
  if (at >= order.length)
    return { turn, since: seconds, done: 1, rests: (at - order.length) / rest };
  const since = (at - turn) * seconds;
  return { turn, since, done: doneAfter(work, order[turn]!.size, Math.max(0, since - walk)) };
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
  const cover = coverOf(farm, plot);
  const still = { before: cover, after: cover, front: Front.none, corner: [false, false], lane: 1, done: 0 } as const; // prettier-ignore
  const { job } = farm;
  if (job === 'burn') return burnLook(plot, burningOn(farm, time)) ?? still;
  if (!isToil(job) || index < 0) return still;
  const { before, after, front, lane } = workOf(farm, job);
  if (time === undefined) return { ...still, before, after: before };
  const { turn, done, rests } = shiftOf(farm, job, time);
  const corner = cornerOf(job, plot);
  if (job === 'graze' && index !== turn) {
    // The longer since they were there, the more of it is up again.
    const n = farm.order.length,
      ago = (((time / WORK.graze.seconds + sample(farm.seed, 0, 7) * n - index - 1) % n) + n) % n;
    return { before: after, after: before, front: Front.settle, corner, lane: 1, done: Math.min(1, ago / Math.max(1, n - 1)) }; // prettier-ignore
  }
  if (rests === undefined)
    return index === turn
      ? { before, after, front, corner, lane, done }
      : { ...still, before, after, done: +(index < turn) };
  const back = (rests - FORGETS.from - FORGETS.spread * plot.own) / FORGETS.takes;
  // What comes back does it a character at a time.
  return { before: after, after: before, front: Front.settle, corner, lane, done: Math.min(1, Math.max(0, back)) }; // prettier-ignore
}

/** When the people of a farm come and go, minutes past midnight. */
const hoursOf = (seed: number) =>
  [WORKDAY.from, WORKDAY.to].map((at) => at + (sample(seed, 0, 8) - 0.5) * 2 * WORKDAY.spread) as [
    number,
    number,
  ];
/** Whether the people of a farm are out at this minute of the day. */
export function atWork(seed: number, minutes: number): boolean {
  const [from, to] = hoursOf(seed);
  return minutes >= from && minutes < to;
}
const DAY = 24 * 60 * 60;
/**
 * The clock a farm's work goes by, s: the shared one, but it stands still while nobody is out, so in
 * the morning everything is as they left it. Without the city's `midnight` the map shows some hour
 * that it is not, and then it runs all through that or not at all.
 */
export function workClock(seed: number, time: number, minutes: number, midnight?: number): number {
  const [from, to] = hoursOf(seed);
  const day = (to - from) * 60;
  if (midnight === undefined)
    return minutes >= from && minutes < to ? time : Math.floor(time / DAY) * day;
  return Math.floor(midnight / DAY) * day + Math.min(day, Math.max(0, time - midnight - from * 60));
}

const keyOf = (block: Block, half: 0 | 1) => blockKey(block) * 2 + half;
/** How many of them are kept, some views' worth from as far up as they are drawn: the oldest go. */
const KEPT = 16_000;
function keep<Of>(all: Map<number, Of>, key: number, one: Of) {
  all.set(key, one);
  if (all.size > KEPT) all.delete(all.keys().next().value!);
}

type Covered = (at: Spot) => boolean | undefined;

/** A bit for each of the places in a plot where its cover is looked at (`LOOKED`). */
const PLACES = LOOKED.flatMap((x) => LOOKED.map((y) => [x, y] as const));
/** At most so many of those may be off the field, or nobody works the plot. */
const OFF = Math.floor(PLACES.length * 0.2);

/** The farms there are, each worked out once a day, and again when more of the map has come in. */
export class Farms {
  private shapes = new Map<number, FarmShape>();
  private farms = new Map<number, Farm>();
  /** What each grows, which goes by the day alone. */
  private grown = new Map<number, Growth>();
  /** Which of a plot's `PLACES` are in its farm's own block, a bit for each. */
  private held = new WeakMap<Plot, number>();
  /** Which plots of a farm the map has as farmland, as far as anybody asked. */
  private mapped = new Map<number, Map<Plot, boolean>>();
  /** Those that may be another by now: as they were, until there is time for them (`soon`). */
  private old = new Map<number, Farm>();
  private calendar: Calendar | undefined;
  private day = NaN;
  /** Goes up whenever a farm may be another than it was. */
  news = 0;
  /** Those that somebody clicked, for as long as the map is open. */
  private called = new Map<number, Called>();

  /**
   * `covered` says of a place on the ground whether it is farmland, or undefined where the map has
   * nothing or not yet, and `lies` whether a farm is within some bounds of the map.
   */
  constructor(
    private covered: Covered,
    private lies: Lies,
    private lay = new FieldLay(),
  ) {}

  /** More of the map is in, or less: forgets the farms that reach into these parts of it, m. */
  recover(covered: Covered, parts: readonly Box[]) {
    this.covered = covered;
    this.news++;
    // Of each kind the oldest are gone (`KEPT`), not always the same ones.
    for (const all of [this.shapes, this.farms])
      for (const [key, { box }] of all) {
        if (!parts.some((part) => meet(box, part))) continue;
        this.mapped.delete(key);
        const farm = this.farms.get(key);
        if (!farm) continue;
        this.farms.delete(key);
        keep(this.old, key, farm);
      }
  }
  /** The city's date, and what grows there when. */
  update(calendar: Calendar) {
    const day = epochDay(calendar.year, 1, 1) + calendar.dayOfYear;
    if (day === this.day) return;
    this.day = day;
    this.calendar = calendar;
    this.news++;
    // Some may still be as they were on the day before that.
    for (const [key, farm] of this.farms) keep(this.old, key, farm);
    this.farms = new Map();
    this.grown.clear();
  }

  /** The farm, if the frame has time for it (spare.ts). Else as it was before, or none at all yet. */
  soon(block: Block, half: 0 | 1): Farm | undefined {
    const key = keyOf(block, half);
    const known = this.farms.get(key);
    if (known) return known;
    return this.lay.spare.left() ? this.at(block, half) : this.old.get(key);
  }

  /** Whether the ground of one of those is still turning. */
  turning(clock: number) {
    for (const called of this.called.values()) if (turnedInto(called, clock) < 1) return true;
    return false;
  }
  /** Has a farm do something else than the calendar says. */
  call(block: Block, half: 0 | 1, called: Called): Farm {
    const key = keyOf(block, half);
    this.called.set(key, called);
    this.farms.delete(key);
    this.news++;
    return this.at(block, half);
  }

  /** Whether a place on the ground is in a block's own strip, rather than nearer to another line. */
  private holds([strip, i, j]: Block, at: Spot): boolean {
    if (strip === OPEN && !this.lay.lines.length) return true;
    const found = this.lay.find(...at);
    if (found?.strip !== strip) return false;
    const [, col, row] = this.lay.blockOf(found);
    return col === i && row === j;
  }

  at(block: Block, half: 0 | 1): Farm {
    const key = keyOf(block, half);
    const known = this.farms.get(key);
    if (known) return known;
    let shape = this.shapes.get(key);
    if (!shape) keep(this.shapes, key, (shape = farmShape(this.lay, block, half)));
    const called = this.called.get(key);
    let grown = called ? growthAt(called.step) : this.grown.get(key);
    if (!grown) keep(this.grown, key, (grown = growthOf(shape, this.calendar!, this.lies)));
    const { chores, ...growth } = grown;
    const placeIn = ({ at, size }: Plot, [x, y]: Spot) =>
      inFarm(shape, [at[0] + size[0] * x, at[1] + size[1] * y]);
    // Nobody goes where the fields of the next road or creek have begun, wherever the map has any.
    const heldOf = (plot: Plot) => {
      let held = this.held.get(plot);
      if (held === undefined) {
        held = PLACES.reduce((all, to, i) => all | (+this.holds(block, placeIn(plot, to)) << i), 0);
        this.held.set(plot, held);
      }
      return held;
    };
    let asked = this.mapped.get(key);
    if (!asked) keep(this.mapped, key, (asked = new Map()));
    const mapped = (plot: Plot) => {
      let is = asked.get(plot);
      if (is === undefined) asked.set(plot, (is = isMapped(plot)));
      return is;
    };
    const isMapped = (plot: Plot) => {
      const held = heldOf(plot);
      let off = 0;
      for (let i = 0; i < PLACES.length; i++) if (!((held >> i) & 1)) off++;
      // Nor where the map has nothing: some of it stays blank for good.
      for (let i = 0; i < PLACES.length && off <= OFF; i++)
        if ((held >> i) & 1 && !this.covered(placeIn(plot, PLACES[i]!))) off++;
      return off <= OFF;
    };
    // Asking the map about every plot is most of the work here, and to most farms nobody goes.
    let order: readonly Plot[] | undefined;
    const orderOf = () =>
      (order ??= ORDER.map((at) => shape.plots[at]!).filter(
        (plot) => plot !== shape.home && mapped(plot),
      ));
    let job = jobOf(shape, chores, growth.progress);
    /** Of long strips one is worked, and the other has only what grows there. */
    const worked = job && growth.row !== undefined ? orderOf().filter(({ row }) => row === growth.row) : undefined; // prettier-ignore
    if (job && (worked ?? orderOf()).length < LEAST[job]) job = undefined;
    const farm: Farm = {
      ...shape,
      ...growth,
      // A hut that the edge of the field would cut through is none.
      home: shape.home && mapped(shape.home) ? shape.home : undefined,
      // Whoever worked there before is still on their way home from another one.
      key: called ? key + ((called.nth % 1000) + 1) / 1024 : key,
      called,
      job,
      get order() {
        return job && worked ? worked : orderOf();
      },
      idle: job && worked && orderOf().filter((plot) => !worked.includes(plot)),
    };
    keep(this.farms, key, farm);
    this.old.delete(key);
    return farm;
  }
}

/** Whether the middle of a farm is within some bounds, for a ground (land.ts). */
export const liesOn =
  (ground: Ground): Lies =>
  ({ middle }, [west, south, east, north]) => {
    const [lng, lat] = ground.lngLat(middle);
    return lng >= west! && lng <= east! && lat >= south! && lat <= north!;
  };
