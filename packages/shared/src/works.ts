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

/** What the city itself does on its streets; each part only where the pack has it. */
export type StreetWorksConfig = { collection?: CollectionConfig; repairs?: RepairsConfig };
export type RuntimeStreetWorks = {
  [K in keyof StreetWorksConfig]: Omit<NonNullable<StreetWorksConfig[K]>, 'source'>;
};

/** Sources stay in the pack: the page carries only what the map needs. */
export function runtimeStreetWorks({ collection, repairs }: StreetWorksConfig): RuntimeStreetWorks {
  return {
    ...(collection && { collection: { hours: collection.hours } }),
    ...(repairs && { repairs: { hours: repairs.hours, share: repairs.share } }),
  };
}
