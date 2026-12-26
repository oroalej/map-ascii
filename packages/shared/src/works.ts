import type { Source } from './schemas';

/** Local hours (0-24) of one day. */
export type WorkHours = { from: number; to: number };

/** The garbage round: a truck goes from street to street, and people hurry out with their bags. */
export type CollectionConfig = { hours: WorkHours; source: Source[] };

/** Road repairs: a crew digs up one lane of a street for a day, somewhere else the next. */
export type RepairsConfig = {
  hours: WorkHours;
  /** How much of the city has one on a day: the chance of each square of about 600 m. */
  share: number;
  potholes?: PotholesConfig;
  source: Source[];
};

/**
 * Potholes: the rain opens them in the streets that a repair crew comes to, some days or months
 * before it does, and they are there until it has patched them.
 */
export type PotholesConfig = {
  /** How many of them open in each month, January first, 0-1 of as many as there can be. */
  months: number[];
  source: Source[];
};

/** New concrete: a street of slabs is rebuilt one half at a time, and each lies closed while it hardens. */
export type ConcretingConfig = {
  hours: WorkHours;
  /** How many there are at a time: the share of the squares of about 600 m with such streets. */
  share: number;
  source: Source[];
};

/**
 * Where the trucks for the repairs, the concrete and the branches of a storm come from and go back to:
 * the gate of the city's yard of road machines, whose rows are in the pack's `grounds/`.
 */
export type DepotConfig = { at: [lng: number, lat: number]; source: Source[] };

/** Police checkpoints at night, where a road crew would have room: one lane is left, and every driver stops. */
export type CheckpointsConfig = {
  /** From one evening until the next morning, local hours. */
  hours: { from: number; until: number };
  /** How much of the city has one on a night: the chance of each square of about 600 m. */
  share: number;
  source: Source[];
};

/** Construction sites: beside a street here and there a new building rises, floor by floor. */
export type ConstructionConfig = {
  hours: WorkHours;
  /** How many there are at a time: the share of the squares of about 600 m that have one. */
  share: number;
  /** How many days one takes, from the first stake until its crew has left; without it, half a year. */
  days?: number;
  /** None are real projects, so there may be nothing to cite. */
  source?: Source[];
};

/** What the city itself does on its streets; each part only where the pack has it. */
export type StreetWorksConfig = {
  collection?: CollectionConfig;
  repairs?: RepairsConfig;
  concreting?: ConcretingConfig;
  depot?: DepotConfig;
  checkpoints?: CheckpointsConfig;
  construction?: ConstructionConfig;
};
type Runtime<T> = Omit<T, 'source'>;
export type RuntimeStreetWorks = {
  collection?: Runtime<CollectionConfig>;
  repairs?: Omit<Runtime<RepairsConfig>, 'potholes'> & { potholes?: Runtime<PotholesConfig> };
  concreting?: Runtime<ConcretingConfig>;
  depot?: Runtime<DepotConfig>;
  checkpoints?: Runtime<CheckpointsConfig>;
  construction?: Runtime<ConstructionConfig>;
};

/** Two cars bump on a street now and then, and are cleared away; nobody is ever hurt. */
export type AccidentsConfig = {
  /** From the end of one to the next, minutes: at least and at most. */
  every: [number, number];
  source: Source[];
};
export type RuntimeAccidents = Omit<AccidentsConfig, 'source'>;

/** Sources stay in the pack: the page carries only what the map needs. */
export function runtimeStreetWorks({
  collection,
  repairs,
  concreting,
  depot,
  checkpoints,
  construction,
}: StreetWorksConfig): RuntimeStreetWorks {
  return {
    ...(collection && { collection: { hours: collection.hours } }),
    ...(repairs && {
      repairs: {
        hours: repairs.hours,
        share: repairs.share,
        ...(repairs.potholes && { potholes: { months: repairs.potholes.months } }),
      },
    }),
    ...(concreting && { concreting: { hours: concreting.hours, share: concreting.share } }),
    ...(depot && { depot: { at: depot.at } }),
    ...(checkpoints && { checkpoints: { hours: checkpoints.hours, share: checkpoints.share } }),
    ...(construction && {
      construction: {
        hours: construction.hours,
        share: construction.share,
        ...(construction.days && { days: construction.days }),
      },
    }),
  };
}

/**
 * How many days ahead the street works are shown for a month (1–12) that is picked in the month
 * `now`: the next one of that name to come, where every month on the way there counts as 30 days.
 */
export const daysAhead = (month: number, now: number): number => ((month - now + 12) % 12) * 30;

/** Which of them get on with the months, in plain words, for what a visitor is told of a month. */
export const monthlyWorks = (works: RuntimeStreetWorks | undefined): string[] => [
  ...(works?.construction ? ['building sites'] : []),
  ...(works?.repairs || works?.concreting ? ['road repairs'] : []),
];
