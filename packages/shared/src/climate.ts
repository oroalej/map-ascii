/**
 * A city's climate, as far as the map shows it: which way the wind blows by season (the city
 * pack's `climate`, SPEC.md §4). Zod-free, like `constants.ts`, so the renderer and the web app
 * can use it; the `Climate` schema in `schemas.ts` validates it.
 */

import { epochDay, occurrence, validMonthDay } from './seasons';

export const CROP_STAGES = [
  'fallow',
  'flooded',
  'transplanted',
  'growing',
  'ripe',
  'harvested',
] as const;
export type CropStage = (typeof CROP_STAGES)[number];
/** The same for what grows on dry land: bare earth, first leaves, up to full height, ripe, cleared. */
export const FIELD_STAGES = ['bare', 'sprouting', 'growing', 'ripe', 'cut'] as const;
export type FieldStage = (typeof FIELD_STAGES)[number];
/** The crops beside rice that can be drawn (packages/renderer/src/fields/). */
export const FIELD_PLANTS = ['corn', 'sugarcane'] as const;
export type FieldPlant = (typeof FIELD_PLANTS)[number];

/** How a tree can look from above. Each has its own outline, colors and leaves. */
export const TREE_LOOKS = ['dome', 'spreading', 'layered', 'flowering', 'palm', 'needle'] as const;
export type TreeLook = (typeof TREE_LOOKS)[number];
/** How common each look is among trees whose kind the map doesn't know: weights, any scale. */
export type TreeMix = Partial<Record<TreeLook, number>>;
/** A city-calendar stage beginning on canonical MM-DD, until the next entry. */
export type CropCalendarEntry = { from: string; stage: CropStage };
export type CropCalendar = {
  calendar: CropCalendarEntry[];
  source: string;
  notes?: string;
  /** Palay drying, straw fires, ducks and hand tractors; absent means none of them. */
  harvest?: HarvestConfig;
  /** How far farms keep to dates of their own; absent means they all plant and reap as one. */
  stagger?: StaggerConfig;
};
export type CropNow = { stage: CropStage; progress: number };
/** A crop that some of the city's farms grow instead of rice. */
export type FieldCropConfig = {
  plant: FieldPlant;
  /**
   * How many of the farms grow it, 0–1, within which bounds, `[west, south, east, north]`; absent
   * means anywhere. The first that a farm is in counts.
   */
  areas: { share: number; bounds?: [number, number, number, number] }[];
  calendar: { from: string; stage: FieldStage }[];
  stagger?: StaggerConfig;
  source: string;
  notes?: string;
};
export type CropsConfig = { rice?: CropCalendar; others?: FieldCropConfig[] };

/** How evenly a city's farms are spread over the crop calendar. */
export type StaggerConfig = {
  /** Most farms are up to so many days ahead of the calendar, or behind it. */
  days: number;
  /** The share of farms that plant at any time of the year instead, 0–1. */
  offSeason: number;
  source: string;
};

/** A span of the day in hours, `[start, end)`, on the shown clock. */
export type HourSpan = [start: number, end: number];

/** The city's harvest scene (the pack's `climate.crops.rice.harvest`, SPEC.md §4). */
export type HarvestConfig = {
  /** When palay lies spread out to dry; outside these hours it is heaped and covered. */
  dryingHours: HourSpan;
  /** When field piles of straw burn; absent means the city shows no smoke. */
  burningHours?: HourSpan;
  tractors: boolean;
  ducks: boolean;
  source: string;
};

/** The harvest scene at one moment of one crop stage. */
export type HarvestNow = {
  /** Share of drying slots in use, 0–1. */
  drying: number;
  /** Whether palay is out at this hour, rather than heaped and covered. */
  spread: boolean;
  /** Share of working farmers on a hand tractor rather than behind a carabao, 0–1. */
  tractors: number;
};

const inHours = ([start, end]: HourSpan, minutes: number) =>
  minutes >= start * 60 && minutes < end * 60;

/** Where in `[from, to]` the value `at` falls, clamped to 0–1. */
const ramp = (at: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** Progress of `harvested` by which drying and hauling are over. */
const DRYING_FADE_END = 0.6;
/**
 * The least of the harvest's drying there is on any day of the year, for each share of the farms that
 * plant at a time of their own: some of those have always just reaped.
 */
const DRYING_OFF_SEASON = 0.5;
/** Share of farmers who plow or haul with a hand tractor while the stage calls for one. */
const HAND_TRACTOR_SHARE = 0.5;

/**
 * The harvest scene for a crop stage at `minutes` past midnight. Drying swells through the last
 * half of `ripe` and fades over the first 60 % of `harvested`, so the window follows the calendar
 * rather than dates of its own. Where farms keep other dates than the calendar's (`stagger`), some
 * palay dries all through the year.
 */
export function harvestAt(
  crop: CropNow | undefined,
  harvest: HarvestConfig | undefined,
  minutes: number,
  stagger?: Pick<StaggerConfig, 'offSeason'>,
): HarvestNow | undefined {
  if (!harvest || !crop) return undefined;
  const { stage, progress } = crop;
  const reaped = stage === 'harvested';
  const season =
    stage === 'ripe' ? ramp(progress, 0.5, 1) : reaped ? 1 - ramp(progress, 0, DRYING_FADE_END) : 0;
  const drying = Math.max(season, (stagger?.offSeason ?? 0) * DRYING_OFF_SEASON);
  const early = reaped && progress < DRYING_FADE_END;
  return {
    drying,
    spread: inHours(harvest.dryingHours, minutes),
    tractors: harvest.tractors && (stage === 'flooded' || early) ? HAND_TRACTOR_SHARE : 0,
  };
}

/** Parse an annual crop date without accepting rolled-over or noncanonical dates. */
export function cropDate(from: string): { month: number; day: number } | undefined {
  if (!/^\d{2}-\d{2}$/.test(from)) return undefined;
  const date = { month: Number(from.slice(0, 2)), day: Number(from.slice(3)) };
  return validMonthDay(date) ? date : undefined;
}

/** Resolve a validated calendar on a zero-based city day, preserving leap-day semantics. */
export function cropStageAt(
  crops: ClimateConfig['crops'],
  year: number,
  dayOfYear: number,
): CropNow | undefined {
  return crops?.rice && stageAt(crops.rice.calendar, year, dayOfYear);
}

/** The stage of any calendar on a zero-based city day, and how far through it that is, 0–1. */
export function stageAt<Stage extends string>(
  calendar: readonly { from: string; stage: Stage }[],
  year: number,
  dayOfYear: number,
): { stage: Stage; progress: number } {
  const day = epochDay(year, 1, 1) + dayOfYear;
  // A farm that keeps dates of its own may be well into the year before or after.
  const its = new Date(day * 86_400_000).getUTCFullYear();
  const starts = [its - 1, its, its + 1]
    .flatMap((y) =>
      calendar.flatMap((entry) => {
        const date = cropDate(entry.from);
        if (!date) throw new Error(`Invalid crop date: ${entry.from}`);
        const start = occurrence(y, date);
        return start === undefined ? [] : [{ day: start, stage: entry.stage }];
      }),
    )
    .sort((a, b) => a.day - b.day);
  const nextIndex = starts.findIndex((start) => start.day > day);
  const start = starts[nextIndex - 1];
  const next = starts[nextIndex];
  if (!start || !next) throw new Error('Crop calendar must contain an annual stage start');
  return { stage: start.stage, progress: (day - start.day) / (next.day - start.day) };
}

/** How hard the wind blows, calmest first. */
export const WIND_STRENGTHS = ['calm', 'breeze', 'gusty', 'storm'] as const;
export type WindStrength = (typeof WIND_STRENGTHS)[number];

/** A prevailing wind: where it blows from (compass degrees, 0 north, 90 east) and how hard. */
export type PrevailingWind = { from: number; strength: WindStrength };

/** A season's wind, in the months (1–12) it blows. */
export type WindSeason = PrevailingWind & { name?: string; months: number[] };

export type ClimateConfig = {
  /** The seasons' winds; a month in none of them gets `default`. */
  wind: WindSeason[];
  default: PrevailingWind;
  /** Where the seasons come from (content rule: claims carry a source). */
  source: string;
  crops?: CropsConfig;
  /** Dawn mist over paddies and water; absent means none. */
  mist?: MistConfig;
  /** Showers that pass by themselves; absent means it rains only in a storm. */
  showers?: ShowersConfig;
  /** Low ground where rain stands longest; absent, the engine's own hollows are all there is. */
  floods?: FloodsConfig;
  /** Which trees the city grows; absent means the engine's own mix. */
  trees?: { mix: TreeMix; source: string };
};

/** How much dawn mist a city gets through the year. */
export type MistConfig = {
  /** Density by month, January first: twelve values in 0–1. */
  months: number[];
  source: string;
};

/** How often it rains through the year. */
export type ShowersConfig = {
  /** Days with rain in an average month, January first: twelve counts, as the source gives them. */
  rainyDays: number[];
  source: string;
};

/** Where a city floods first (the renderer's life/flood.ts). */
export type FloodsConfig = {
  /** Known low areas, each a circle: its middle, [lng, lat], and its radius, m. */
  lowlands: { name: string; at: [lng: number, lat: number]; radius: number }[];
  source: string;
  notes?: string;
};
/** As many as the map's shaders can take, of which it sends those near the view. */
export const MAX_LOWLANDS = 24;

/** The wind when a city has no climate: a breeze from the east. */
export const DEFAULT_WIND: PrevailingWind = { from: 90, strength: 'breeze' };

/** The prevailing wind in `month` (1–12). */
export function seasonalWind(climate: ClimateConfig | undefined, month: number): PrevailingWind {
  if (!climate) return DEFAULT_WIND;
  const season = climate.wind.find((s) => s.months.includes(month));
  return season ? { from: season.from, strength: season.strength } : climate.default;
}

/** An arrow pointing the way a wind from `from` degrees blows (for the HUD). */
export function windArrow(from: number): string {
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  return arrows[Math.round((((from % 360) + 360) % 360) / 45) % 8]!;
}
