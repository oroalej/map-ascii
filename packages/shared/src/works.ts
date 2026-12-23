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
  source: Source[];
};

/** Construction sites: beside a street here and there a new building rises, floor by floor. */
export type ConstructionConfig = {
  hours: WorkHours;
  /** How many there are at a time: the share of the squares of about 600 m that have one. */
  share: number;
  /** How many days one takes, from the first stake until its crew has left; without it, five weeks. */
  days?: number;
  /** None are real projects, so there may be nothing to cite. */
  source?: Source[];
};

/** What the city itself does on its streets; each part only where the pack has it. */
export type StreetWorksConfig = {
  collection?: CollectionConfig;
  repairs?: RepairsConfig;
  construction?: ConstructionConfig;
};
export type RuntimeStreetWorks = {
  [K in keyof StreetWorksConfig]: Omit<NonNullable<StreetWorksConfig[K]>, 'source'>;
};

/** Sources stay in the pack: the page carries only what the map needs. */
export function runtimeStreetWorks({
  collection,
  repairs,
  construction,
}: StreetWorksConfig): RuntimeStreetWorks {
  return {
    ...(collection && { collection: { hours: collection.hours } }),
    ...(repairs && { repairs: { hours: repairs.hours, share: repairs.share } }),
    ...(construction && {
      construction: {
        hours: construction.hours,
        share: construction.share,
        ...(construction.days && { days: construction.days }),
      },
    }),
  };
}
