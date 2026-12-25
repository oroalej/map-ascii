/**
 * The menu's Sunrise and Sunset (SPEC.md §4 "Time of day"): the hour of the city's day at which the
 * sun stands low over the view, and the minute or so in which it gets there.
 */
import { atCityMinutes, cityTime, type ClockZone } from './clock';
import { solarAltitude } from './sun';

export type GoldenTime = 'sunrise' | 'sunset';

export const GOLDEN = {
  /** How high the sun stands as each begins to play and where it comes to rest, degrees. */
  sunrise: [-3, 3.5],
  sunset: [10, 1.5],
  /** It takes so long, s, and slows down on its way: 1 is not at all. */
  seconds: 65,
  slows: 1.7,
} as const;

/** How high the sun stands `seconds` into its play, degrees; and stays once that is over. */
export function goldenAltitude(kind: GoldenTime, seconds: number): number {
  const [from, to] = GOLDEN[kind];
  const left = 1 - Math.min(1, Math.max(0, seconds / GOLDEN.seconds));
  return to + (from - to) * left ** GOLDEN.slows;
}

/**
 * When the sun stands so high over `lng`, `lat` on the city's day of `date`, in minutes past its
 * midnight: before noon for a sunrise, after it for a sunset. Where it never does, the hour that
 * comes closest: noon in the polar night, midnight in the polar day.
 */
export function goldenMinutes(
  kind: GoldenTime,
  altitude: number,
  date: Date,
  zone: ClockZone,
  lng: number,
  lat: number,
): number {
  const midnight = atCityMinutes(date, zone, 0).getTime();
  const at = (minutes: number) => new Date(midnight + minutes * 60_000);
  // The sun's noon by the city's clock, a quarter of an hour off at most.
  let high = 24 * 60 - cityTime(at(12 * 60), { lng }).minutes;
  let low = high + (kind === 'sunrise' ? -12 : 12) * 60;
  for (let i = 0; i < 20; i++) {
    const between = (low + high) / 2;
    if (solarAltitude(at(between), lng, lat) < altitude) low = between;
    else high = between;
  }
  return high;
}
