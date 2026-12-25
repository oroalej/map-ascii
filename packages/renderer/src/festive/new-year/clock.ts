/** What goes on at New Year at an hour of the city's clock (`SeasonConfig.revels`), all of it 0-1. */
import { curveAt, intoEve, revelsAt, type RhythmCurve } from '@atlas/shared';
import { clamp } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import { fireworksIn } from '../weather';

export type Doings = {
  /** Fireworks over the city, and what is let off in its streets. */
  sky: number;
  streets: number;
  /** How many of the families are out. */
  crowd: number;
  /** Red paper on the ground, and how far the morning's sweeping has got, from the first to the last. */
  scraps: number;
  swept: number;
  /** Stalls with horns and round fruits. */
  stalls: number;
  /** How many s it is past midnight, or before it. */
  midnight: number;
  /** How far all have taken cover from the rain and the storm (../weather.ts), and how wet the streets are. */
  cover: number;
  gale: number;
  wet: number;
};

/** By the hour of the day after the eve, and of the eve itself. */
const SCRAPS: RhythmCurve = [
  [0, 0.45],
  [0.5, 0.8],
  [6, 1],
  [23.9, 0.9],
];
/** From when to when streets are swept, in minutes of the day. */
const SWEEPS = [330, 690] as const;
const STALLS: RhythmCurve = [
  [0, 0],
  [7, 0],
  [8.5, 1],
  [20, 1],
  [21.5, 0],
  [23.9, 0],
];
/** By day only a few are out with a horn; and it takes less to get out than to light anything. */
const DAYTIME: RhythmCurve = [
  [0, 0],
  [8, 0],
  [10, 0.3],
  [23.9, 0.4],
];
const OUT = 0.45;
/** Whoever only looks at the season sees midnight once in so many s, so long after it begins. */
const AGAIN = 70,
  FIRST = 16;

/** In a storm only a stubborn few send any up, so many s after midnight. */
const STUBBORN = [0, 50, 0.12] as const;
/** What the rain leaves of how much goes up into the sky. */
const skyIn = (level: number, midnight: number, weather: FestiveFrame['weather']) =>
  level * fireworksIn(weather) +
  (midnight >= STUBBORN[0] && midnight < STUBBORN[1] ? STUBBORN[2] * level * weather.gale : 0);
/** Nobody sweeps in the rain: what was to be swept by now is still there. */
const sweptIn = (swept: number, { cover }: FestiveFrame['weather']) =>
  swept < 1 ? swept * (1 - 0.6 * cover) : swept;

export function doingsOf(frame: FestiveFrame): Doings | undefined {
  const { season, night, preview, minutes, time, weather } = frame;
  const revels = season?.revels;
  if (!revels) return undefined;
  const { cover, gale, wet } = weather;
  if (preview) {
    const midnight = (time % AGAIN) - FIRST;
    return night > 0.5
      ? { sky: skyIn(1, midnight, weather), streets: 1, crowd: 1, scraps: 0.6, swept: 0, stalls: 0, midnight, cover, gale, wet }
      : { sky: 0, streets: 0.14, crowd: 0.4, scraps: 0.9, swept: sweptIn(0.4, weather), stalls: 1, midnight: Infinity, cover, gale, wet }; // prettier-ignore
  }
  const since = intoEve(revels.eve, frame);
  if (since === undefined) return undefined;
  const level = revelsAt(revels, frame);
  const after = since >= 1440;
  const midnight = (since - 1440) * 60;
  return {
    sky: skyIn(level, midnight, weather),
    streets: level,
    crowd: Math.max(level ** OUT, after ? 0 : curveAt(DAYTIME, minutes)),
    scraps: after ? curveAt(SCRAPS, minutes) : 0.45 * level,
    swept: after ? sweptIn(clamp((minutes - SWEEPS[0]) / (SWEEPS[1] - SWEEPS[0])), weather) : 0,
    stalls: after ? 0 : curveAt(STALLS, minutes),
    ...{ midnight, cover, gale, wet },
  };
}
