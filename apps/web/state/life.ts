import type { LifeSettings, RainChoice, WindChoice } from '@atlas/renderer';
import { RAIN_KINDS, WIND_STRENGTHS } from '@atlas/shared';
import { create } from 'zustand';

/**
 * The menu's time-of-day choices, in the order of the day: the city's clock now, or a fixed hour in
 * the city today, lit by the sun at that hour and with the traffic of that hour (the city's daily
 * rhythm). The renderer finds the hours of the sunrise and the sunset, and plays them.
 */
export type TimeChoice =
  'live' | 'dawn' | 'sunrise' | 'morning' | 'noon' | 'afternoon' | 'sunset' | 'dusk' | 'night';
export const TIME_CHOICES: readonly TimeChoice[] = [
  'live',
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
export const TIME_MINUTES: Record<Exclude<TimeChoice, 'live'>, number> = {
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
/** Choices saved before the fixed times were hours (they were amounts of daylight). */
const RENAMED: Record<string, TimeChoice> = { day: 'noon' };

const timeChoice = (saved: unknown): TimeChoice => {
  const choice = typeof saved === 'string' ? (RENAMED[saved] ?? saved) : saved;
  return TIME_CHOICES.includes(choice as TimeChoice) ? (choice as TimeChoice) : 'live';
};

/** The menu's wind choices: the season's wind, or a strength (from the season's direction). */
export const WIND_CHOICES: readonly WindChoice[] = ['live', ...WIND_STRENGTHS];

/** The menu's choices of rain: the city's showers as they come, none, or one kind that stays. */
export const RAIN_CHOICES: readonly RainChoice[] = ['live', 'none', ...RAIN_KINDS];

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
  wind: WindChoice;
  rain?: RainChoice;
  season?: string;
  /**
   * The month (1–12) whose trees, grass, rivers, fields, wind and showers show, and by which the
   * street works are shown; without one, today's.
   */
  month?: number | undefined;
};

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

export function saveLifePrefs(slug: string, prefs: LifePrefs) {
  try {
    const storage = window.localStorage;
    const legacy = parsePrefs(storage.getItem(KEY)).season;
    storage.setItem(seasonKey(slug), prefs.season ?? 'auto');
    storage.setItem(
      KEY,
      JSON.stringify({
        enabled: prefs.enabled,
        time: prefs.time,
        wind: prefs.wind,
        rain: prefs.rain,
        ...(typeof legacy === 'string' ? { season: legacy } : {}),
      }),
    );
  } catch {
    // Not remembered; the setting still applies until the page closes.
  }
}

/** The renderer's settings for the preferences. */
export const lifeSettings = ({
  enabled,
  time,
  picked,
  wind,
  rain,
  season,
  month,
}: LifePrefs): LifeSettings => ({
  enabled,
  time: time === 'live' || time === 'sunrise' || time === 'sunset' ? time : TIME_MINUTES[time],
  picked,
  wind,
  rain: rain ?? 'live',
  season: season ?? 'auto',
  month,
});
