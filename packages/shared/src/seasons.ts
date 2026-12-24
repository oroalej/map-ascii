/** Sourced annual decoration calendars. Runtime matching deliberately has no Zod dependency. */
import type { RhythmCurve, SeasonAnchorKind } from './rhythm';
import type { LocalizedText, Source } from './schemas';
import type { SeasonalPoint, CarnivalComponent, CarnivalRide } from './seasonal-record';
import type { SeasonEmojiEntry } from './emoji';
import type { SeasonRevels, SeasonVigil } from './revels';
export * from './seasonal-record';

/** Selected source ways, optionally trimmed to the frontage of an OSM feature. */
export type BuntingCorridor = {
  id: string;
  ways: string[];
  from?: string;
  to?: string;
  spacing_m: number;
  style: 'red-yellow-rectangles';
};

export type MonthDay = { month: number; day: number };
export type NthWeekday = { month: number; weekday: number; nth: number; offset_days: number };
export type SeasonWindow =
  | { from: MonthDay; to: MonthDay }
  | { anchor: NthWeekday; days_before: number; days_after: number };
/** Sourced, schematic property grounds; seasonal only, never permanent land cover. */
export type SeasonGrounds = {
  id: string;
  anchor: string;
  ring: SeasonalPoint[];
  sources: Source[];
};
/** Illustrative overhead fireworks, not surveyed launch sites or an event schedule. */
export const FIREWORK_VARIANTS = ['peony', 'chrysanthemum', 'ring', 'willow'] as const;
export type FireworkVariant = (typeof FIREWORK_VARIANTS)[number];
export type FireworksConfig = { label: string; variants: FireworkVariant[] };
/** Illustrative candles on a seeded `share` of the city's mapped burial markers. */
export type SeasonCandles = { label: string; share: number };
/** Simulated families standing at a seeded `share` of graves, shown by `hours`. */
export type SeasonVisitors = {
  label: string;
  share: number;
  per_grave_family: [number, number];
  max_per_tile: number;
  hours: RhythmCurve;
};
/** Simulated extra crowds around the pack's named landmark churches, shown by `hours`. */
export type SeasonCongregations = {
  label: string;
  landmarks: string[];
  extra: number;
  hours: RhythmCurve;
};
export const SEASON_SHOWS = ['band', 'dance', 'concert', 'vigil'] as const;
/**
 * What goes on in the streets on the days of a season beside its events: a band that marches, dancers,
 * a stage with its public, and people who walk with candles. Nobody is simulated for it, and it is on
 * by the city's clock.
 */
export type SeasonShow = {
  id: string;
  kind: (typeof SEASON_SHOWS)[number];
  label: string;
  /**
   * The way they go, round and round if it ends where it begins, or the one place they are at. Of a
   * concert, the front of its stage and where its public ends.
   */
  path: SeasonalPoint[];
  /** From when until when, in minutes past the city's midnight. */
  hours: [from: number, to: number];
  /**
   * On which days, counted from the one the window goes by (`seasonDay`); on all of them if none. Such a
   * show stays with its own season: in one that includes that (`expandSeasons`), it would be another day.
   */
  days?: number[];
  /** How many there are of them. */
  count?: number;
  /** Where a concert's public stands. */
  grounds?: SeasonalPoint[][];
  sources: Source[];
};
export type RuntimeSeasonShow = Omit<SeasonShow, 'sources'>;
/**
 * Christmas as the streets and churches keep it: all of it illustrative, but for the days and hours,
 * which the season's `sources` name. Hours are minutes past midnight, and may go over it.
 */
export type SeasonChristmas = {
  /** When children go from gate to gate and sing. */
  carolers?: { hours: [from: number, to: number] };
  /** When they dance the pastoras round a plaza's large tree: shepherds under arches of flowers. */
  pastoras?: { hours: [from: number, to: number] };
  /** The Masses before dawn, at the pack's landmark churches: the days, and when one begins and ends. */
  dawn?: { from: MonthDay; to: MonthDay; mass: [from: number, to: number]; landmarks: string[] };
  /** The families' feast, from this evening into the night. */
  feast?: { eve: MonthDay; hours: [from: number, to: number] };
};
export type SeasonConfig = {
  id: string;
  title: LocalizedText;
  window: SeasonWindow;
  includes?: string[];
  emoji?: SeasonEmojiEntry[];
  fireworks?: FireworksConfig;
  grounds?: SeasonGrounds[];
  installations?: SeasonInstallation[];
  lanterns?: { label: string; shape: 'star'; near?: SeasonAnchorKind[]; radius_m?: number };
  bunting?: {
    label: string;
    near: SeasonAnchorKind[];
    radius_m: number;
    spacing_m: number;
    corridors?: BuntingCorridor[];
  };
  stalls?: { label: string; near: SeasonAnchorKind[]; radius_m: number; per_tile: number };
  candles?: SeasonCandles;
  visitors?: SeasonVisitors;
  congregations?: SeasonCongregations;
  revels?: SeasonRevels;
  vigils?: SeasonVigil[];
  shows?: SeasonShow[];
  christmas?: SeasonChristmas;
  sources: Source[];
};

/** Layouts are illustrative; anchors and all geography are resolved by the pipeline. */
export type SeasonInstallation = {
  id: string;
  anchor: string;
  label: string;
  sources: Source[];
  grounds?: string;
} & (
  | { kind: 'christmas-tree'; radius_m: number }
  | {
      kind: 'light-string';
      layout: 'paths' | 'perimeter' | 'building-perimeter' | 'canopy';
      spacing_m: number;
      mount?: 'canopy';
      bulb_spacing_m?: number;
      palette?: 'warm' | 'christmas';
      exclude_tree_crowns?: boolean;
    }
  | { kind: 'decorated-canopy'; trees?: 'inside' | 'overlapping' }
  | {
      kind: 'access-path';
      grounds: string;
      style: 'walkway' | 'driveway' | 'parking';
      points: SeasonalPoint[];
      width_m: number;
    }
  | { kind: 'carnival'; grounds: string; components: CarnivalComponent[]; rides?: CarnivalRide[] }
);

/** The browser needs calendar and admission fields; the pipeline owns source geometry. */
export type RuntimeSeasonInstallation = Pick<
  SeasonInstallation,
  'id' | 'anchor' | 'kind' | 'label'
> & {
  layout?: Extract<SeasonInstallation, { kind: 'light-string' }>['layout'];
  mount?: 'canopy';
  style?: Extract<SeasonInstallation, { kind: 'access-path' }>['style'];
  rides?: CarnivalRide[];
};
export type RuntimeSeasonConfig = Omit<
  SeasonConfig,
  'sources' | 'grounds' | 'installations' | 'bunting' | 'shows'
> & {
  shows?: RuntimeSeasonShow[];
  installations?: RuntimeSeasonInstallation[];
  /** Author of the selected dense bunting records after season composition. */
  buntingSeasonId?: string;
  bunting?: Omit<NonNullable<SeasonConfig['bunting']>, 'corridors'> & {
    corridors?: Pick<BuntingCorridor, 'id' | 'ways'>[];
  };
};
export function runtimeSeason(season: SeasonConfig): RuntimeSeasonConfig {
  const {
    id,
    title,
    window,
    includes,
    emoji,
    fireworks,
    lanterns,
    bunting,
    stalls,
    installations,
    candles,
    visitors,
    congregations,
    revels,
    vigils,
    shows,
    christmas,
  } = season;
  return {
    id,
    title,
    window,
    ...(includes && { includes }),
    ...(emoji && { emoji }),
    ...(fireworks && { fireworks }),
    ...(lanterns && { lanterns }),
    ...(stalls && { stalls }),
    ...(candles && { candles }),
    ...(visitors && { visitors }),
    ...(congregations && { congregations }),
    ...(revels && { revels }),
    ...(vigils && { vigils }),
    ...(shows && { shows: shows.map(({ sources: _, ...show }) => show) }),
    ...(christmas && { christmas }),
    ...(bunting && {
      bunting: {
        label: bunting.label,
        near: bunting.near,
        radius_m: bunting.radius_m,
        spacing_m: bunting.spacing_m,
        ...(bunting.corridors && {
          corridors: bunting.corridors.map(({ id, ways }) => ({ id, ways })),
        }),
      },
    }),
    ...(installations && {
      installations: installations.map((i) => ({
        id: i.id,
        anchor: i.anchor,
        kind: i.kind,
        label: i.label,
        ...(i.kind === 'light-string' && { layout: i.layout, ...(i.mount && { mount: i.mount }) }),
        ...(i.kind === 'access-path' && { style: i.style }),
        ...(i.kind === 'carnival' && i.rides && { rides: i.rides }),
      })),
    }),
  };
}

/** Keep authored installations first, followed by each included list in reference order. */
export function composeSeasonInstallations<T>(
  own: readonly T[] | undefined,
  included: readonly (readonly T[] | undefined)[],
): T[] {
  return [...(own ?? []), ...included.flatMap((list) => list ?? [])];
}

/** Expand the validated, one-level decoration references once, before identity-based caches. */
export function expandSeasons(seasons: readonly RuntimeSeasonConfig[]): RuntimeSeasonConfig[] {
  const byId = new Map(seasons.map((season) => [season.id, season]));
  return seasons.map((season) => {
    const included = (season.includes ?? []).flatMap((id) => {
      const config = byId.get(id);
      return config ? [config] : [];
    });
    const lanterns = season.lanterns ?? included.find((s) => s.lanterns)?.lanterns;
    const buntingSeason = season.bunting ? season : included.find((s) => s.bunting);
    const stalls = season.stalls ?? included.find((s) => s.stalls)?.stalls;
    const fireworks = season.fireworks ?? included.find((s) => s.fireworks)?.fireworks;
    const candles = season.candles ?? included.find((s) => s.candles)?.candles;
    const visitors = season.visitors ?? included.find((s) => s.visitors)?.visitors;
    const congregations =
      season.congregations ?? included.find((s) => s.congregations)?.congregations;
    const christmas = season.christmas ?? included.find((s) => s.christmas)?.christmas;
    const installations = composeSeasonInstallations(
      season.installations,
      included.map((s) => s.installations),
    );
    const emoji = composeSeasonInstallations(
      season.emoji,
      included.map((s) => s.emoji),
    );
    const revels = season.revels ?? included.find((s) => s.revels)?.revels;
    const vigils = composeSeasonInstallations(
      season.vigils,
      included.map((s) => s.vigils),
    );
    const shows = composeSeasonInstallations(
      season.shows,
      included.map((s) => s.shows?.filter(({ days }) => !days)),
    );
    return {
      ...season,
      ...(lanterns && { lanterns }),
      ...(buntingSeason?.bunting && {
        bunting: buntingSeason.bunting,
        ...(season.includes && { buntingSeasonId: buntingSeason.id }),
      }),
      ...(stalls && { stalls }),
      ...(fireworks && { fireworks }),
      ...(candles && { candles }),
      ...(visitors && { visitors }),
      ...(congregations && { congregations }),
      ...(christmas && { christmas }),
      ...(installations.length && { installations }),
      ...(emoji.length && { emoji }),
      ...(revels && { revels }),
      ...(vigils.length && { vigils }),
      ...(shows.length && { shows }),
    };
  });
}

/** Tile records retain the authoring season id when a preview includes its decorations. */
export function admitsSeasonRecord(
  season: { id: string; includes?: readonly string[] },
  recordSeason: string,
): boolean {
  return recordSeason === season.id || season.includes?.includes(recordSeason) === true;
}

/** A calendar day, as days since 1970-01-01 (the existing Life clock's arithmetic). */
export const epochDay = (year: number, month: number, day: number): number =>
  Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);

/** Legacy procession semantics include the offset and permit a fifth weekday to spill. */
export function nthWeekdayDay(rule: NthWeekday, year: number): number {
  const first = epochDay(year, rule.month, 1);
  const weekday = (((first + 4) % 7) + 7) % 7;
  return first + ((rule.weekday - weekday + 7) % 7) + (rule.nth - 1) * 7 + rule.offset_days;
}

/** February 29 is an admissible annual rule; February 30 and April 31 never are. */
export function validMonthDay({ month, day }: MonthDay): boolean {
  return (
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12 &&
    Number.isInteger(day) &&
    day >= 1 &&
    day <= new Date(Date.UTC(2000, month, 0)).getUTCDate()
  );
}
export function occurrence(year: number, date: MonthDay): number | undefined {
  const day = epochDay(year, date.month, date.day);
  return new Date(day * 86_400_000).getUTCMonth() + 1 === date.month ? day : undefined;
}

/** Inclusive annual windows; missing leap-day/fifth-weekday occurrences are skipped. */
export function seasonContains(window: SeasonWindow, year: number, day: number): boolean {
  for (const anchorYear of [year - 1, year, year + 1]) {
    let from: number | undefined;
    let to: number | undefined;
    if ('from' in window) {
      const wraps = window.from.month * 32 + window.from.day > window.to.month * 32 + window.to.day;
      from = occurrence(anchorYear, window.from);
      to = occurrence(anchorYear + Number(wraps), window.to);
    } else {
      const anchor = nthWeekdayDay(window.anchor, anchorYear);
      const unshifted = anchor - window.anchor.offset_days;
      if (new Date(unshifted * 86_400_000).getUTCMonth() + 1 !== window.anchor.month) continue;
      from = anchor - window.days_before;
      to = anchor + window.days_after;
    }
    if (from !== undefined && to !== undefined && day >= from && day <= to) return true;
  }
  return false;
}

/**
 * How many days a day is from the one a season's window goes by: the weekday it is counted from (a
 * feast, say), or its last day. Undefined outside of the season.
 */
export function seasonDay(window: SeasonWindow, day: number): number | undefined {
  const year = new Date(day * 86_400_000).getUTCFullYear();
  for (const near of [year, year + 1, year - 1]) {
    if ('from' in window) {
      const to = occurrence(near, window.to);
      if (to === undefined || to < day) continue;
      return seasonContains(window, year, day) ? day - to : undefined;
    }
    const at = nthWeekdayDay(window.anchor, near);
    if (day >= at - window.days_before && day <= at + window.days_after) return day - at;
  }
  return undefined;
}

/** First match in city-pack order; overlapping seasons are intentionally deterministic. */
export function activeSeason<S extends { id: string; window: SeasonWindow }>(
  seasons: readonly S[] | undefined,
  year: number,
  day: number,
): S | undefined {
  return seasons?.find((season) => seasonContains(season.window, year, day));
}

/** Unknown preview IDs fall back to Today, just like migrated browser preferences. */
export function resolveSeason<S extends { id: string; window: SeasonWindow }>(
  seasons: readonly S[] | undefined,
  choice: string | undefined,
  year: number,
  day: number,
): S | undefined {
  return (
    (choice !== 'auto' && seasons?.find((s) => s.id === choice)) || activeSeason(seasons, year, day)
  );
}
