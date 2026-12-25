/**
 * Rain and wind at any event or season (festive/weather.ts of the renderer): on umbrellas, and on tents
 * and tarpaulins, which sound as those over the market's stalls do (tarps.ts).
 */
import type { WeatherSound } from '@atlas/renderer';
import type { FestiveVoices, Sounds } from './types';

export const WEATHER_LOOPS = {
  /** Drops on many umbrellas: soft round taps on cloth. */
  umbrellaRain: { gain: 0.2, carry: 70, takes: 2 },
} satisfies Sounds;
export const WEATHER_HEARD: FestiveVoices<WeatherSound> = {
  'umbrella-rain': { loop: 'umbrellaRain' },
  'tarp-rain': { loop: 'tarpRain' },
  'tarp-flap': { shot: 'tarpFlap' },
};
