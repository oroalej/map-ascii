/** Sourced annual decoration calendars. Runtime matching deliberately has no Zod dependency. */
import type { RhythmCurve, SeasonAnchorKind } from './rhythm';
import type { LocalizedText, Source } from './schemas';
import type { SeasonalPoint, CarnivalComponent, CarnivalRide } from './seasonal-record';
import type { SeasonEmojiEntry } from './emoji';
import type { SeasonRevels, SeasonVigil } from './revels';
import type { GatheringKind } from './gatherings';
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
/**
 * Illustrative candles on a seeded `share` of the city's mapped burial markers. `bells`: when the
 * cemeteries' chapels toll for the dead, in minutes past midnight.
 */
export type SeasonCandles = { label: string; share: number; bells?: number[] };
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
  /**
   * The Masses before dawn, at the pack's landmark churches: the days, when one begins and ends, and
   * when the bells ring for it.
   */
  dawn?: {
    from: MonthDay;
    to: MonthDay;
    mass: [from: number, to: number];
    bells?: number[];
    landmarks: string[];
  };
  /** The families' feast, from this evening into the night. */
  feast?: { eve: MonthDay; hours: [from: number, to: number] };
};
/**
 * When there is most to see of a season, for whoever picks it: the day, counted from the one the window
 * goes by (`seasonDay`), and the minutes past the city's midnight.
 */
export type SeasonMoment = { day: number; at: number };
export type SeasonConfig = {
  id: string;
  title: LocalizedText;
  window: SeasonWindow;
  /** A season that includes others has its own; without one only what is hung up and set out changes. */
  moment?: SeasonMoment;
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
  /** What of the school year goes on, whatever the day says (gatherings.ts). */
  gathering?: GatheringKind;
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
  | {
      kind: 'christmas-tree';
      radius_m: number;
      /** When its music box plays, in minutes past midnight, also over it; without it, always. */
      hours?: [from: number, to: number];
    }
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
  | {
      kind: 'carnival';
      grounds: string;
      components: CarnivalComponent[];
      rides?: CarnivalRide[];
      /** When it is open, as above: otherwise its rides stand still, and nobody is there. */
      hours?: [from: number, to: number];
    }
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
  hours?: [from: number, to: number];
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
    moment,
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
    gathering,
  } = season;
  return {
    id,
    title,
    window,
    ...(moment && { moment }),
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
    ...(gathering && { gathering }),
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
        ...('hours' in i && i.hours && { hours: i.hours }),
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

/**
 * The season that begins in a year, or whose feast is in it: its first and last day, and the one that its
 * days are counted from. Missing leap-day/fifth-weekday occurrences are skipped.
 */
function seasonIn(window: SeasonWindow, year: number) {
  if ('from' in window) {
    const wraps = window.from.month * 32 + window.from.day > window.to.month * 32 + window.to.day;
    const from = occurrence(year, window.from);
    const to = occurrence(year + Number(wraps), window.to);
    return from === undefined || to === undefined ? undefined : { from, to, by: to };
  }
  const by = nthWeekdayDay(window.anchor, year);
  const unshifted = by - window.anchor.offset_days;
  if (new Date(unshifted * 86_400_000).getUTCMonth() + 1 !== window.anchor.month) return undefined;
  return { from: by - window.days_before, to: by + window.days_after, by };
}
const yearOf = (day: number) => new Date(day * 86_400_000).getUTCFullYear();

/** Inclusive annual windows. */
export function seasonContains(window: SeasonWindow, year: number, day: number): boolean {
  return [year - 1, year, year + 1].some((near) => {
    const season = seasonIn(window, near);
    return !!season && day >= season.from && day <= season.to;
  });
}

/**
 * How many days a day is from the one a season's window goes by: the weekday it is counted from (a
 * feast, say), or its last day. Undefined outside of the season.
 */
export function seasonDay(window: SeasonWindow, day: number): number | undefined {
  const year = yearOf(day);
  for (const near of [year - 1, year, year + 1]) {
    const season = seasonIn(window, near);
    if (season && day >= season.from && day <= season.to) return day - season.by;
  }
  return undefined;
}

/**
 * The day of a season's `moment` for whoever picks it on `day`: that of the season under way, though it
 * may be over, else of the next one to come.
 */
export function seasonMoment(
  { window, moment }: Pick<SeasonConfig, 'window' | 'moment'>,
  day: number,
): number | undefined {
  if (!moment) return undefined;
  // A leap day is up to eight years away.
  for (let year = yearOf(day) - 1, last = year + 9; year <= last; year++) {
    const season = seasonIn(window, year);
    if (season && season.to >= day) return season.by + moment.day;
  }
  return undefined;
}

/** The choice of no season at all, whatever the day: that of a picked month which has none. */
export const NO_SEASON = 'none';

/**
 * How many days of a month a season has, if that makes it one of the month's: two or more, or the day
 * of its `moment`. A single day that spills over, as October's last is of All Saints, does not.
 */
export function daysInMonth(
  { window, moment }: Pick<SeasonConfig, 'window' | 'moment'>,
  year: number,
  month: number,
): number {
  let days = 0;
  let own = false;
  for (let day = epochDay(year, month, 1), end = epochDay(year, month + 1, 1); day < end; day++) {
    const counted = seasonDay(window, day);
    if (counted === undefined) continue;
    days++;
    own ||= counted === moment?.day;
  }
  return days > 1 || own ? days : 0;
}

/** The season of a month: the one with the most days of it, the first in city-pack order of equals. */
export function monthSeason<S extends Pick<SeasonConfig, 'window' | 'moment'>>(
  seasons: readonly S[] | undefined,
  year: number,
  month: number,
): S | undefined {
  let found: S | undefined;
  let most = 0;
  for (const season of seasons ?? []) {
    const days = daysInMonth(season, year, month);
    if (days > most) [found, most] = [season, days];
  }
  return found;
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
  if (choice === NO_SEASON) return undefined;
  return (
    (choice !== 'auto' && seasons?.find((s) => s.id === choice)) || activeSeason(seasons, year, day)
  );
}
