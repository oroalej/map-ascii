/** The river's procession: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { RiverSound, RiverTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const RIVER_LOOPS = {
  /** Water at the hulls. */
  hulls: { gain: 0.13, carry: 60 },
} satisfies Sounds;
export const RIVER_SHOTS = {
  /** The men of one boat, who answer whoever greets them. */
  hoy: { gain: 0.3, carry: 160, takes: 3 },
} satisfies Sounds;
export const RIVER_HEARD: FestiveVoices<RiverSound> = {
  'river-hulls': { loop: 'hulls' },
  // The church it comes to, over the water.
  'river-bell': { shot: 'bell', gain: 0.45 },
  'river-burst': { shot: 'burst', gain: 0.5 },
};
export const RIVER_TAPS: FestiveAnswers<RiverTap> = {
  // A match, and the cup of leaves as it is let go.
  'river-candle': [{ name: 'flame' }, { name: 'plop', after: 0.5, gain: 0.5, rate: 1.3 }],
  // All who paddle cry out, and the doves go up.
  'river-barge': [
    { name: 'viva' },
    { name: 'wingsFlock', after: 0.35, gain: 0.5 },
    { name: 'wingsPigeon', after: 0.6, gain: 0.4 },
  ],
  // They cry out as one and dig in.
  'river-boat': [{ name: 'hoy' }, { name: 'splash', after: 0.55, gain: 0.35, rate: 1.25 }],
};
