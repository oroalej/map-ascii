/**
 * Dry days under a closed sky (SPEC.md §4 "Gray days"): the light is soft and even, and nothing has a
 * shadow. The city pack says how many of a month's days are so (`climate.clouds.gray`), and the date
 * says which, so every browser has the same ones.
 */
import { utilitySeed, type ClimateConfig } from '@atlas/shared';
import { hashed, ramp } from './sky';

export const GRAY = {
  /** For each day that is gray from morning to night, so many more are so for a part of it. */
  parts: 0.8,
  /** When the sky of such a day opens or closes, minutes, and how long that takes it. */
  turns: [10.5 * 60, 14.5 * 60],
  takes: 45,
  /** How long one day's sky takes to become the next one's, before and after midnight. */
  night: 60,
  /** How much of a storm's dark it brings to the lamps: as much as a drizzle's clouds (showers.ts). */
  gloom: 0.3,
  /** How high the sun stands at most for whoever feels it then, degrees (`feltSun`). */
  felt: 31,
} as const;
const DAY = 24 * 60;

/** How far a day's own sky is closed at a time of it. */
function skyOf(day: number, minutes: number, share: number, seed: number): number {
  const draw = (what: string) => hashed(day, utilitySeed(`gray:${what}`, seed));
  const dice = draw('day');
  if (dice < share) return 1;
  if (dice >= share * (1 + GRAY.parts)) return 0;
  const [first, last] = GRAY.turns;
  const turn = first + (last - first) * draw('turn');
  const closes = ramp(minutes, turn, turn + GRAY.takes);
  return draw('half') < 0.5 ? closes : 1 - closes;
}

/**
 * How far the sky is closed on a dry day, 0–1, at a time of it: `day` counts the city's days, and
 * `month` (1–12) is the one whose weather the visitor picked, if any.
 */
export function grayAt(
  climate: ClimateConfig | undefined,
  month: number | undefined,
  { day, minutes }: { day: number; minutes: number },
  seed: number,
): number {
  const gray = climate?.clouds?.gray;
  if (!gray) return 0;
  // Each day goes by its own month, or the sky would jump at midnight as one month follows another.
  const sky = (of: number, at: number) =>
    skyOf(of, at, gray[month ? month - 1 : new Date(of * DAY * 60_000).getUTCMonth()]!, seed);
  const today = sky(day, minutes);
  const next = ramp(minutes, DAY - GRAY.night, DAY + GRAY.night);
  if (next > 0) return today + (sky(day + 1, 0) - today) * next;
  const last = 1 - ramp(minutes, -GRAY.night, GRAY.night);
  return last > 0 ? today + (sky(day - 1, DAY) - today) * last : today;
}

/**
 * How high the sun stands for whoever is out in it, degrees: under a gray sky never so high that they
 * open a parasol, look for shade or say that it is hot, nor that a carabao wallows from the heat or
 * dust whirls rise off the fields.
 */
export const feltSun = (altitude: number, gray: number): number =>
  gray > 0.5 ? Math.min(altitude, GRAY.felt) : altitude;
