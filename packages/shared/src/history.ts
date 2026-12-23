/**
 * The year timeline (SPEC.md §7) as the browser reads it: which years a city can show, and what
 * stood there before its present-day map begins. City packs write it as `history/timeline.json`
 * and `history/first-seen.json`; `@atlas/content` checks both and compiles this. No zod here: the
 * browser only checks the shape (`isCityHistory`).
 */
import type { AtlasClass } from './schemas';

/** A year the timeline can stop at. Between stops the map holds the last one. */
export type HistoryStop = {
  year: number;
  /** How the year is written when it stands for a longer time, e.g. "1840s". */
  label?: string;
  title: string;
  /** What the picture is based on, and what is guessed. */
  note: string;
  /** Any of it is placed approximately or illustrated, so the timeline says so. */
  approximate?: boolean;
  sources: readonly { title: string; url?: string }[];
};

export type HistoryPosition = readonly [number, number];
export type HistoryGeometry =
  | { type: 'Point'; coordinates: HistoryPosition }
  | { type: 'LineString'; coordinates: readonly HistoryPosition[] }
  | { type: 'Polygon'; coordinates: readonly (readonly HistoryPosition[])[] }
  | { type: 'MultiPolygon'; coordinates: readonly (readonly (readonly HistoryPosition[])[])[] };

/** Something that stood in the past, drawn like any mapped feature of its class. */
export type HistoryFeature = {
  id: string;
  class: AtlasClass;
  kind?: string;
  name?: string;
  /** Shown from this year until `end_year` (exclusive). */
  start_year: number;
  end_year?: number;
  /** Meters: a building's height, or a street's or river's width. */
  height?: number;
  width?: number;
  /** Placed or dated approximately: a building has every other character dimmed. */
  approximate?: boolean;
  /** Present-day map features this one stands in for while it is shown. */
  replaces?: readonly string[];
  geometry: HistoryGeometry;
};

/** Ground filled with illustrated houses: the place has a source, each house on it does not. */
export type HistorySettlement = {
  id: string;
  name?: string;
  start_year: number;
  end_year?: number;
  /** How many houses to draw, where they fit. */
  houses: number;
  /** Its outline, as a closed ring. */
  ring: readonly HistoryPosition[];
};

export type CityHistory = {
  /** In year order; the last one is the present-day map. */
  stops: readonly HistoryStop[];
  /**
   * The first year drawn from the present-day map. Before it, only `features`, `settlements` and
   * the classes in `keep` (rivers and the like) are drawn, so nothing modern shows in an old year.
   */
  mapFrom: number;
  keep: readonly AtlasClass[];
  /** Fill open land in the years before `mapFrom` with illustrated trees and grass. */
  countryside?: boolean;
  features: readonly HistoryFeature[];
  settlements: readonly HistorySettlement[];
  /**
   * Present-day buildings the yearly satellite data first shows after `mapFrom`: year → feature
   * ids. A building in no list was already there, or was never seen clearly enough to say.
   */
  firstSeen: Readonly<Record<string, readonly string[]>>;
};

/** The stop shown for a year: the last one at or before it, else the first. */
export function stopFor(stops: readonly HistoryStop[], year: number): HistoryStop | undefined {
  let found = stops[0];
  for (const stop of stops) if (stop.year <= year) found = stop;
  return found;
}

export const shownIn = (
  feature: Pick<HistoryFeature, 'start_year' | 'end_year'>,
  year: number,
): boolean =>
  feature.start_year <= year && (feature.end_year === undefined || year < feature.end_year);
