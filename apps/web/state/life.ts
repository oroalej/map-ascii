import type { LifeSettings, RainChoice, WindChoice } from '@atlas/renderer';
import {
  daysInMonth,
  monthSeason,
  NO_SEASON,
  RAIN_KINDS,
  seasonMoment,
  WIND_STRENGTHS,
  type SeasonMoment,
  type SeasonWindow,
} from '@atlas/shared';
import { create } from 'zustand';

type SunTime = 'sunrise' | 'sunset';
type NamedTime =
  'live' | 'late' | 'dawn' | 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night' | SunTime;
/**
 * The menu's time-of-day choices, in the order of the day: the city's clock now, or a fixed hour in
 * the city, lit by the sun at that hour and with the traffic of that hour (the city's daily rhythm).
 * The renderer finds the hours of the sunrise and the sunset, and plays them. The hour of a picked
 * season that is none of them is a number, in minutes past midnight.
 */
export type TimeChoice = NamedTime | number;
export const TIME_CHOICES: readonly NamedTime[] = [
  'live',
  'late',
  'dawn',
  'sunrise',
  'morning',
  'noon',
  'afternoon',
  'sunset',
  'dusk',
  'night',
];
/** Each fixed choice's local time, in minutes past midnight; the renderer finds the sun's own. */
export const TIME_MINUTES: Record<Exclude<NamedTime, 'live'>, number> = {
  // The small hours, when hardly anyone is out and traffic lights may only blink.
  late: 2 * 60,
  // Around sunrise all year, when the mist lies out: half an hour earlier winter has none yet.
  dawn: 6 * 60,
  sunrise: 6 * 60 + 15,
  morning: 8 * 60,
  noon: 12 * 60,
  // When a mountain is deepest in the clouds of its day.
  afternoon: 15 * 60,
  sunset: 17 * 60 + 30,
  dusk: 18 * 60,
  night: 22 * 60,
};
export const minutesOf = (time: Exclude<TimeChoice, 'live'>) =>
  typeof time === 'number' ? time : TIME_MINUTES[time];
/** Whether the renderer plays it, at the sun's own hour. */
const playsSun = (time: TimeChoice): time is SunTime => time === 'sunrise' || time === 'sunset';
/** The choice for so many minutes: one of the menu's fixed hours if there is one. */
const timeAt = (minutes: number): TimeChoice =>
  TIME_CHOICES.find(
    (name) => name !== 'live' && !playsSun(name) && TIME_MINUTES[name] === minutes,
  ) ?? minutes;
/** Choices saved before the fixed times were hours (they were amounts of daylight). */
const RENAMED: Record<string, NamedTime> = { day: 'noon' };

const timeChoice = (saved: unknown): TimeChoice => {
  if (typeof saved === 'number')
    return Number.isInteger(saved) && saved >= 0 && saved < 1440 ? timeAt(saved) : 'live';
  const choice = typeof saved === 'string' ? (RENAMED[saved] ?? saved) : saved;
  return TIME_CHOICES.includes(choice as NamedTime) ? (choice as NamedTime) : 'live';
};

/** The menu's wind choices: the season's wind, or a strength (from the season's direction). */
export const WIND_CHOICES: readonly WindChoice[] = ['live', ...WIND_STRENGTHS];

/** The menu's choices of rain: the city's showers as they come, none, a dry gray sky, or one kind that stays. */
export const RAIN_CHOICES: readonly RainChoice[] = ['live', 'none', 'overcast', ...RAIN_KINDS];

/** What the menu offers to come down: a storm is the hardest rain there, and brings its own wind. */
export type SkyRain = RainChoice | 'storm';

/**
 * The life layer's settings (SPEC.md §4 "Life layer"): a viewer preference, not view state, so
 * it is remembered in this browser rather than mirrored in the URL. Only the month is the other way
 * round: a link can show the city in April, and whoever comes back sees today.
 */
export type LifePrefs = {
  enabled: boolean;
  time: TimeChoice;
  /** How often a time was picked on this page: a sunrise or sunset plays for each. Not remembered. */
  picked?: number;
  /** A storm is a wind here, whatever `rain` says: it brings its own (`skyRain`, `pickRain`). */
  wind: WindChoice;
  rain?: RainChoice;
  /** The wind that was chosen before the storm, to go back to: not remembered. */
  beforeStorm?: WindChoice;
  season?: string;
  /**
   * The month (1–12) whose trees, grass, rivers, fields, wind and showers show, and by which the
   * street works are shown; without one, today's.
   */
  month?: number | undefined;
  /** The time and month that picking the season set, and what they were before: not remembered. */
  fromSeason?: { time: TimeChoice; month: number; before: Moment } | undefined;
  /**
   * What a click has the map jump to (SPEC.md §4 "Set off"), instead of the time and the month that are
   * chosen: they show again once it is gone. Not remembered, nor in the URL.
   */
  jump?: Jump | undefined;
  /** The season is that of the link one came with, so it is not remembered either. */
  linked?: boolean | undefined;
  /** The city's seasons, which a picked month chooses among: not remembered. */
  seasons?: readonly PickedSeason[] | undefined;
};
type Moment = Pick<LifePrefs, 'time' | 'month'>;
/** An hour, in minutes past midnight, and a day since 1970-01-01 and its month if it isn't today. */
export type Jump = { minutes: number; day?: number | undefined; month?: number | undefined };
/** What of a pack's season picking it goes by. */
type PickedSeason = { id: string; window: SeasonWindow; moment?: SeasonMoment };

/** The time and the month at which a season is shown when it is picked on `day` in the city. */
function momentOf(season: PickedSeason | undefined, day: number) {
  const shown = season && seasonMoment(season, day);
  if (shown === undefined) return undefined;
  const month = new Date(shown * 86_400_000).getUTCMonth() + 1;
  return { time: timeAt(season!.moment!.at), month };
}

/** The year whose calendar says which seasons a month has. */
const thisYear = () => new Date().getUTCFullYear();

/**
 * The season for the map: the one picked by hand, else that of the picked month (none, if it has
 * none), else today's (`auto`).
 */
export function seasonChoice(
  season: string | undefined,
  month: number | undefined,
  seasons: readonly PickedSeason[] | undefined,
): string {
  if (season && season !== 'auto') return season;
  if (!month || !seasons?.length) return 'auto';
  return monthSeason(seasons, thisYear(), month)?.id ?? NO_SEASON;
}

/** The time and the month without what picking a season has set. */
const unpicked = ({ time, month, fromSeason }: LifePrefs): Moment => ({
  time: fromSeason && fromSeason.time === time ? fromSeason.before.time : time,
  month: fromSeason && fromSeason.month === month ? fromSeason.before.month : month,
});
/** The time and the month that show. The years before today's map have no seasons (`past`). */
export const momentShown = (prefs: LifePrefs, past: boolean): Moment => {
  if (past) return unpicked(prefs);
  const { jump } = prefs;
  if (!jump) return prefs;
  // On another day it is that day's month, and else the one that is picked.
  return { time: timeAt(jump.minutes), month: jump.day === undefined ? prefs.month : jump.month };
};
/** What changes with a time or a month that the visitor sets. */
export const setMoment = (
  prefs: LifePrefs,
  past: boolean,
  moment: Partial<Moment>,
): Partial<LifePrefs> => ({
  ...(past && { ...unpicked(prefs), fromSeason: undefined }),
  // In another month it is still the hour that something has set off.
  ...(prefs.jump && { jump: moment.time ? undefined : { minutes: prefs.jump.minutes } }),
  ...('month' in moment && leaveSeason(prefs, moment.month)),
  ...(moment.time && { picked: (prefs.picked ?? 0) + 1 }),
  ...moment,
});

/**
 * A season that was picked by hand stays until the month changes: then the month's own shows, and the
 * time that the season had set is back as it was. It stays where the new month is one of its own.
 */
export function leaveSeason(prefs: LifePrefs, month: number | undefined): Partial<LifePrefs> {
  const picked = prefs.seasons?.find((s) => s.id === prefs.season);
  if (!picked || (month && daysInMonth(picked, thisYear(), month))) return {};
  return { season: 'auto', time: unpicked(prefs).time, fromSeason: undefined };
}

/**
 * What picking a season changes: the time and the month go along with one that has a moment, and are
 * back as they were with any other. What the visitor has set by hand since then stays. Without a season
 * it is Today, which is today's month too.
 */
export function pickSeason(
  prefs: LifePrefs,
  season: PickedSeason | undefined,
  day: number,
): Partial<LifePrefs> {
  const before = unpicked(prefs);
  const moment = momentOf(season, day);
  return {
    season: season?.id ?? 'auto',
    ...(moment ?? before),
    ...(!season && { month: undefined }),
    fromSeason: moment && { ...moment, before },
    linked: undefined,
    ...(prefs.jump && { jump: undefined }),
  };
}

/** The season for a link to what is shown: only while the hour is its own, which goes along with it. */
export const seasonInUrl = ({ season, time, fromSeason }: LifePrefs, past: boolean) =>
  !past && fromSeason?.time === time && season !== 'auto' ? season : undefined;

/** The choice of rain that shows: a storm goes before the rain that was chosen without it. */
export const skyRain = ({ wind, rain }: LifePrefs): SkyRain =>
  wind === 'storm' ? wind : (rain ?? 'live');
/** What picking a rain changes: a storm brings its wind along, and any other rain ends the storm. */
export function pickRain({ wind, beforeStorm }: LifePrefs, choice: SkyRain): Partial<LifePrefs> {
  if (choice === 'storm') return wind === 'storm' ? {} : { wind: choice, beforeStorm: wind };
  return { rain: choice, ...(wind === 'storm' && { wind: beforeStorm ?? 'live' }) };
}

const DEFAULTS: LifePrefs = {
  enabled: true,
  time: 'live',
  wind: 'live',
  rain: 'live',
  season: 'auto',
};

export const useLifeStore = create<LifePrefs>()(() => ({ ...DEFAULTS }));

const KEY = 'atlas.life';
const seasonKey = (slug: string) => `${KEY}.season.${slug}`;
const parsePrefs = (raw: string | null): Partial<LifePrefs> => {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};

/** The saved preferences, or the defaults (storage can be missing or blocked). */
export function loadLifePrefs(slug: string, seasons: readonly { id: string }[] = []): LifePrefs {
  try {
    const storage = window.localStorage;
    const saved = parsePrefs(storage.getItem(KEY));
    let preview = storage.getItem(seasonKey(slug));
    if (preview === null && seasons.some((s) => s.id === saved.season)) {
      preview = saved.season!;
      try {
        storage.setItem(seasonKey(slug), preview);
        delete saved.season;
        storage.setItem(KEY, JSON.stringify(saved));
      } catch {
        /* The valid legacy choice still applies when writes are blocked. */
      }
    }
    return {
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
      time: timeChoice(saved.time),
      wind: WIND_CHOICES.includes(saved.wind as WindChoice) ? (saved.wind as WindChoice) : 'live',
      rain: RAIN_CHOICES.includes(saved.rain!) ? saved.rain! : 'live',
      season: seasons.some((s) => s.id === preview) ? preview! : 'auto',
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * Put what this browser remembers into the store, once. The month is only in the URL (`month`): without
 * one there, a remembered season has its own. A season of the URL (`linked`) goes before that one, as if
 * it had been picked.
 */
export function restoreLife(
  slug: string,
  seasons: readonly PickedSeason[] | undefined,
  day: number,
  month: number | undefined,
  linked?: string,
) {
  const prefs = loadLifePrefs(slug, seasons);
  const moment = momentOf(
    seasons?.find((s) => s.id === prefs.season),
    day,
  );
  const own: LifePrefs = {
    ...prefs,
    month: moment?.month,
    fromSeason: moment && { ...moment, before: { time: 'live', month: undefined } },
    linked: undefined,
    seasons,
  };
  const asked = seasons?.find((s) => s.id === linked);
  // The remembered one may be the same, at another hour.
  const picked =
    asked && (asked.id !== prefs.season || moment?.time !== prefs.time)
      ? { ...pickSeason(own, asked, day), linked: true }
      : undefined;
  let shown: LifePrefs = { ...own, ...picked };
  // A link's month has its own season. A remembered one of another month steps aside for this visit,
  // with the hour that it had set, and stays remembered.
  const left = !asked && month ? leaveSeason(own, month) : {};
  if (left.season) {
    const time = left.time!;
    const before = { time, month: undefined };
    // No month is 0: this only keeps `saveLifePrefs` from taking the hour for the visitor's.
    const fromSeason = time === own.time ? undefined : { time, month: 0, before };
    shown = { ...own, ...left, fromSeason, linked: true };
  }
  useLifeStore.setState({ ...shown, month: month ?? shown.month });
}

export function saveLifePrefs(slug: string, prefs: LifePrefs) {
  const { linked, fromSeason } = prefs;
  try {
    const storage = window.localStorage;
    const { season: legacy, time: before } = parsePrefs(storage.getItem(KEY));
    if (!linked) storage.setItem(seasonKey(slug), prefs.season ?? 'auto');
    storage.setItem(
      KEY,
      JSON.stringify({
        enabled: prefs.enabled,
        // The hour of a link's season isn't the visitor's: what there was stays.
        time: linked && fromSeason?.time === prefs.time ? before : prefs.time,
        wind: prefs.wind,
        rain: prefs.rain,
        ...(typeof legacy === 'string' ? { season: legacy } : {}),
      }),
    );
  } catch {
    // Not remembered; the setting still applies until the page closes.
  }
}

/** The renderer's settings for the preferences, in a year before today's map or not. */
export const lifeSettings = (prefs: LifePrefs, past = false): LifeSettings => {
  const { enabled, picked, wind, rain, season, jump } = prefs;
  const { time, month } = momentShown(prefs, past),
    day = past ? undefined : jump?.day;
  return {
    enabled,
    time: time === 'live' || playsSun(time) ? time : minutesOf(time),
    picked,
    wind,
    rain: rain ?? 'live',
    // Another day has its own.
    season: day === undefined ? seasonChoice(season, month, prefs.seasons) : 'auto',
    month,
    day,
  };
};
