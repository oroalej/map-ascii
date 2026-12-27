import type { LngLat } from './schemas';
import type { WorkHours } from './works';

/** A place where public transport is known to wait in line for passengers, along one side of a street. */
export type StandConfig = {
  id: string;
  mode: 'tricycle' | 'jeepney';
  /** From behind the last one to before the first one, the way that they drive off. */
  from: LngLat;
  to: LngLat;
  /** On which side of the street, for whoever drives that way; the right one when left out. */
  side?: 'left' | 'right';
  /** The end of `life.routes` that they are bound for, where that is known: their drivers call it. */
  bound?: string;
  source: string;
};
export type RuntimeStand = Omit<StandConfig, 'id' | 'source'>;

/**
 * How the crowds of a city move through its day (SPEC.md §4 "Crowds"): out of the side streets into
 * the main roads in the morning and back in the afternoon, and lines of tricycles where they wait
 * for passengers. A city without it has none of them.
 */
export type CrowdsConfig = {
  tide: {
    /** Working days, 0 is Sunday. */
    weekdays: number[];
    /** When most are on their way to work and school, and when they are on their way home. */
    morning: WorkHours;
    evening: WorkHours;
  };
  /** When tricycles stand in line. */
  lines: WorkHours;
  /** Where they are known to; the other places of tricycles are worked out from the map. */
  stands?: StandConfig[];
  source: string;
};
/** The part that a map in the browser goes by. */
export type RuntimeCrowds = Omit<CrowdsConfig, 'source' | 'stands'> & {
  stands?: readonly RuntimeStand[];
  /** When Mass begins, by the day of the week, min of the day. */
  mass: readonly { weekdays: readonly number[]; starts: readonly number[] }[];
  /** When classes begin, min of the day: until then students are on their way there. */
  classes?: number;
};

/** How long the tide takes to rise and to fall, min. */
export const TIDE_RAMP = 25;

/**
 * Which way the tide runs, and how strongly: from 0 to 1 while people leave their streets, and from
 * 0 to -1 while they come back.
 */
export function tideAt(
  { weekdays, morning, evening }: CrowdsConfig['tide'],
  { minutes, weekday }: { minutes: number; weekday: number },
): number {
  if (!weekdays.includes(weekday)) return 0;
  const level = ({ from, to }: WorkHours) =>
    Math.max(
      0,
      Math.min(1, (minutes - from * 60) / TIDE_RAMP + 1, (to * 60 - minutes) / TIDE_RAMP + 1),
    );
  return level(morning) - level(evening);
}
