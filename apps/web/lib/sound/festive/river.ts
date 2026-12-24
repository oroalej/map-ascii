/** The river's procession: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { RiverSound, RiverTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const RIVER_LOOPS = {} satisfies Sounds;
export const RIVER_SHOTS = {} satisfies Sounds;
export const RIVER_HEARD: FestiveVoices<RiverSound> = {};
export const RIVER_TAPS: FestiveAnswers<RiverTap> = {
  // A match, and the cup of leaves as it is let go.
  'river-candle': [{ name: 'flame' }, { name: 'plop', after: 0.5, gain: 0.5, rate: 1.3 }],
};
