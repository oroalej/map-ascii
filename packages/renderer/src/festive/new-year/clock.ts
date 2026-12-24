/** What goes on at New Year at an hour of the city's clock (`SeasonConfig.revels`), all of it 0-1. */
import { curveAt, intoEve, revelsAt, type RhythmCurve } from '@atlas/shared';
import { clamp } from '../../scenes/stage';
import type { FestiveFrame } from '../types';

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

export function doingsOf(frame: FestiveFrame): Doings | undefined {
  const { season, night, preview, minutes, time } = frame;
  const revels = season?.revels;
  if (!revels) return undefined;
  if (preview) {
    const midnight = (time % AGAIN) - FIRST;
    return night > 0.5
      ? { sky: 1, streets: 1, crowd: 1, scraps: 0.6, swept: 0, stalls: 0, midnight }
      : { sky: 0, streets: 0.14, crowd: 0.4, scraps: 0.9, swept: 0.4, stalls: 1, midnight: Infinity }; // prettier-ignore
  }
  const since = intoEve(revels.eve, frame);
  if (since === undefined) return undefined;
  const level = revelsAt(revels, frame);
  const after = since >= 1440;
  return {
    sky: level,
    streets: level,
    crowd: Math.max(level ** OUT, after ? 0 : curveAt(DAYTIME, minutes)),
    scraps: after ? curveAt(SCRAPS, minutes) : 0.45 * level,
    swept: after ? clamp((minutes - SWEEPS[0]) / (SWEEPS[1] - SWEEPS[0])) : 0,
    stalls: after ? 0 : curveAt(STALLS, minutes),
    midnight: (since - 1440) * 60,
  };
}
