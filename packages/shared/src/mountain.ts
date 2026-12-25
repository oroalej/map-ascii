/**
 * A mountain that makes its own clouds (the city pack's `climate.mountain`, SPEC.md §4 "Clouds on the
 * mountain"): how much of its slopes they cover through the day and the year, and how far down. The
 * renderer draws them and the menu says what they do, both by these. Zod-free, like `climate.ts`.
 */
import { curveAt } from './rhythm';

/** A waterfall on its slopes, whose water goes by the month and by the rain up there. */
export type MountainFall = {
  name: Record<string, string>;
  /** Where the water leaves the rock, the middle of the pool it lands in, and where it runs out of that. */
  lip: [lng: number, lat: number];
  pool: [lng: number, lat: number];
  out: [lng: number, lat: number];
  /** Half the pool's size, east to west and north to south, m. */
  half: [number, number];
  /** Where the map goes to show it. */
  view: { lat: number; lng: number; zoom: number };
  source: string;
  notes?: string;
};

export type MountainConfig = {
  /** What it is called, in the city's languages, and what else people search for. */
  name: Record<string, string>;
  altNames?: string[];
  /** Where the map goes to show it: on its slopes, with the top in view. */
  view: { lat: number; lng: number; zoom: number };
  /** From this height on, m, people live on its slopes, and talk of its clouds. */
  foot: number;
  clouds: {
    /**
     * Through the day: the hour, the share of the slopes in cloud there and then, 0–1, and the height
     * that the clouds come down to, m.
     */
    hours: [hour: number, share: number, base: number][];
    /** How cloudy each month is, January first: a factor on the share, 0–1. */
    months: number[];
    /** The cap that stays on the top all day in each month, as a share, 0–1. */
    cap: number[];
  };
  /** Clouds spill over its ridge, on the side that the wind blows to. Absent means they never do. */
  pours?: {
    /** From which height on a ridge has any, m. */
    over: number;
    /** How much there is of it through the day, by the hour, 0–1. */
    hours: [hour: number, share: number][];
    /** And in each month, January first: a factor on that, 0–1. */
    months: number[];
    source: string;
    notes?: string;
  };
  /** Rain on its slopes raises the river in the city (renderer mountain/rain.ts). Absent means none. */
  rain?: {
    /** Where the map goes to see that river rise. */
    river: { name: Record<string, string>; view: { lat: number; lng: number; zoom: number } };
    /** The clearer river that it runs into, and where the two waters are seen to mix. */
    meets?: { name: Record<string, string>; view: { lat: number; lng: number; zoom: number } };
    source: string;
    notes?: string;
  };
  falls?: MountainFall[];
  source: string;
  notes?: string;
};

/**
 * What rain on the mountain has come to, one after another: its clouds darken, it rains on the slopes,
 * the river in the city rises, stands high, and goes down again.
 */
export const MOUNTAIN_RAIN = ['darkening', 'raining', 'rising', 'high', 'sinking'] as const;
export type MountainRain = (typeof MOUNTAIN_RAIN)[number];

/** How many clouds there are: the share of the slopes they cover, 0–1, from which height on, m. */
export type SlopeClouds = { share: number; base: number };

/** What they are doing, for words about them; `few` is no more than the cap on its top. */
export type CloudMood = 'gathering' | 'covered' | 'thinning' | 'few';

/**
 * The mountain as somebody on its slopes finds it: what its clouds are doing, or that one is in them,
 * in the fog that comes down its valleys at night, still in its shadow after sunrise, or below a ridge
 * that they pour over.
 */
export type CloudsHere = CloudMood | 'inside' | 'flowing' | 'shaded' | 'pouring';

const DAY = 24 * 60;
/** From this share on a mountain is in cloud, and up to that one there are only a few. */
const COVERED = 0.54,
  FEW = 0.2;
/** How far apart two moments are that tell what the clouds are doing, minutes. */
const WHILE = 45;

/** The clouds on the slopes in `month` (1–12), `minutes` past local midnight. */
export function slopeClouds(
  { clouds }: MountainConfig,
  { month, minutes }: { month: number; minutes: number },
): SlopeClouds {
  const at = (pick: 1 | 2) =>
    curveAt(
      clouds.hours.map((point) => [point[0], point[pick]]),
      minutes,
    );
  return {
    share: Math.max(at(1), clouds.cap[month - 1]!) * clouds.months[month - 1]!,
    base: at(2),
  };
}

/** How much of them spills over its ridge in `month` (1–12), `minutes` past midnight, 0–1. */
export const cloudPours = (
  { pours }: MountainConfig,
  { month, minutes }: { month: number; minutes: number },
): number => (pours ? curveAt(pours.hours, minutes) * pours.months[month - 1]! : 0);

/** Whether they are gathering then, cover the mountain, thin out, or have mostly left it. */
export function cloudMood(
  config: MountainConfig,
  { month, minutes }: { month: number; minutes: number },
): CloudMood {
  const at = (minute: number) =>
    slopeClouds(config, { month, minutes: (minute + DAY) % DAY }).share;
  const now = at(minutes);
  if (now >= COVERED) return 'covered';
  const { cap, months } = config.clouds;
  if (now <= Math.max(FEW, cap[month - 1]! * months[month - 1]! + 0.01)) return 'few';
  return at(minutes + WHILE) >= at(minutes - WHILE) ? 'gathering' : 'thinning';
}
