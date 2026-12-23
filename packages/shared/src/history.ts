/**
 * The year timeline (SPEC.md §7) as the browser reads it: which years a city can show, and what
 * stood there before its present-day map begins. City packs write it as `history/timeline.json`
 * and `history/first-seen.json`; `@atlas/content` checks both and compiles this. No zod here: the
 * browser only checks the shape (`isCityHistory`).
 */
import type { HistoryLife, HistoryScene } from './history-scene';
import type { AtlasClass } from './schemas';

export type HistorySource = { title: string; url?: string; note?: string };

/** Where the camera stands for something: a place in the middle of the view, and a zoom. */
export type HistoryView = { at: HistoryPosition; zoom: number };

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
  /** The whole town as it was, which playback shows before it visits the stop's moments. */
  view?: HistoryView;
  /** Its everyday life, for a year before `mapFrom`. */
  life?: HistoryLife;
  sources: readonly HistorySource[];
};

/**
 * Something that happened between the stop before and this one, or a building of that time: the
 * timeline takes the visitor there and tells its story.
 */
export type HistoryMoment = HistoryView & {
  /** `moment/<slug>`. */
  id: string;
  /** The year of the stop it is shown at. */
  stop: number;
  /** When it happened, as written: "21 March 1945". */
  when: string;
  circa?: boolean;
  title: string;
  text: string;
  /** The feature it is about, highlighted while the story is open. */
  feature?: string;
  /** What plays on the map meanwhile. */
  scene?: HistoryScene;
  sources: readonly HistorySource[];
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
  /**
   * Present-day map features this one speaks for before `mapFrom`: water is left out while this is
   * shown, a building whether it is shown or not, so what opened later stays away until then.
   */
  replaces?: readonly string[];
  /** For its information dialog; only named features have one. */
  about?: { circa?: boolean; placed?: 'approximate'; sources: readonly HistorySource[] };
  geometry: HistoryGeometry;
};

/** Ground filled with houses: the place has a source, each house on it does not. */
export type HistorySettlement = {
  id: string;
  name?: string;
  start_year: number;
  end_year?: number;
  /**
   * How many illustrated houses to draw, where they fit; or `today`, for a town seen from above in
   * that year: today's buildings and streets on its ground stand in for what stood there.
   */
  houses: number | 'today';
  /** How many of them, 0–1, have an iron roof instead of palm thatch. */
  iron?: number;
  /** Its outline, as a closed ring. */
  ring: readonly HistoryPosition[];
};

/**
 * Ground that satellites measured as built-up, by the first of a few years that shows it. It says
 * where the town had reached, never which building stood there.
 */
export type BuiltUpGround = {
  /** The measured years, in order. */
  years: readonly number[];
  /** The grid's north-west corner and the size of its cells, in degrees. */
  west: number;
  north: number;
  cell: number;
  /** From the north, a character per cell: which of `years`, by its index, or `.` for none. */
  rows: readonly string[];
};

export type CityHistory = {
  /** In year order; the last one is the present-day map. */
  stops: readonly HistoryStop[];
  /** In the order they are visited: by stop, then as the pack lists them. */
  moments: readonly HistoryMoment[];
  /**
   * The first year drawn from the present-day map. Before it, only `features`, `settlements`,
   * `builtUp` ground and the classes in `keep` (rivers and the like) are drawn, so nothing modern
   * shows in an old year.
   */
  mapFrom: number;
  keep: readonly AtlasClass[];
  /** Fill open land in the years before `mapFrom` with illustrated trees and grass. */
  countryside?: boolean;
  features: readonly HistoryFeature[];
  settlements: readonly HistorySettlement[];
  /**
   * From its first year until `mapFrom`, today's buildings and streets are drawn on this ground,
   * as a guess, unless a feature `replaces` them or the satellite data first shows them later.
   */
  builtUp?: BuiltUpGround;
  /** The first year in which today's subdivisions and their names are known to have existed. */
  subdivisionsFrom?: number;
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
