/** The parade: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { ParadeSound, ParadeTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const PARADE_LOOPS = {
  // The drum line of the nearest band; those that are simulated and their drum line are heard from much farther off.
  paradeCadence: { gain: 0.3, carry: 150, takes: 3 },
  paradeFlags: { gain: 0.16, carry: 45 },
} satisfies Sounds;
export const PARADE_SHOTS = {
  paradeFanfare: { gain: 0.24, carry: 280, takes: 2 },
  paradeWhistle: { gain: 0.045, carry: 150, takes: 2 },
  paradeCommand: { gain: 0.17, carry: 110, takes: 2 },
  paradeStamp: { gain: 0.26, carry: 130 },
  paradeRuffle: { gain: 0.14, carry: 150 },
  paradeUnfurl: { gain: 0.16, carry: 70 },
} satisfies Sounds;
export const PARADE_HEARD: FestiveVoices<ParadeSound> = {
  'parade-cadence': { loop: 'paradeCadence' },
  'parade-flags': { loop: 'paradeFlags' },
  'parade-whistle': { shot: 'paradeWhistle' },
  'parade-batons': { shot: 'paradeRuffle' },
  // An officer at the stand, whose contingent looks up to it as it passes.
  'parade-eyes': { shot: 'paradeCommand' },
};
export const PARADE_TAPS: FestiveAnswers<ParadeTap> = {
  'parade-fanfare': [{ name: 'paradeFanfare' }, { name: 'cheer', after: 3.4, gain: 0.5 }],
  // "Eyes … right!", "ready, front!" by the same officer, and the block's one stamp (parade/ranks.ts).
  'parade-salute': [
    { name: 'paradeCommand', who: 0 },
    { name: 'paradeCommand', who: 1, after: 3.2, gain: 0.8 },
    { name: 'paradeStamp', after: 4.4 },
  ],
  'parade-colors': [{ name: 'paradeRuffle' }, { name: 'paradeUnfurl', after: 0.1 }],
  'parade-cheer': [{ name: 'cheer' }, { name: 'paradeUnfurl', after: 0.2, rate: 1.5, gain: 0.5 }],
};
