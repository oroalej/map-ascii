/** Rain and wind at any event or season: on umbrellas, and on tents and tarpaulins (festive/weather.ts of the renderer). */
import type { WeatherSound } from '@atlas/renderer';
import type { FestiveVoices, Sounds } from './types';

export const WEATHER_LOOPS = {
  /** Drops on many umbrellas: soft round taps on cloth. */
  umbrellaRain: { gain: 0.2, carry: 70, takes: 2 },
  /** On a sheet of canvas over somebody's head: slower and deeper. */
  tarpRain: { gain: 0.22, carry: 50, takes: 2 },
} satisfies Sounds;
export const WEATHER_SHOTS = {
  /** A sheet that snaps once in a gust. */
  tarpFlap: { gain: 0.17, carry: 90, takes: 3 },
} satisfies Sounds;
export const WEATHER_HEARD: FestiveVoices<WeatherSound> = {
  'umbrella-rain': { loop: 'umbrellaRain' },
  'tarp-rain': { loop: 'tarpRain' },
  'tarp-flap': { shot: 'tarpFlap' },
};
