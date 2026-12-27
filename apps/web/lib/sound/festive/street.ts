/** The processions through the streets, and their Masses: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { StreetSound, StreetTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const STREET_LOOPS = {
  // The band behind the image, with a hymn of our own; and bells of the church it comes to, which are imagined.
  bandHymn: { gain: 0.34, carry: 260, takes: 2 },
  peal: { gain: 0.26, carry: 420 },
} satisfies Sounds;
export const STREET_SHOTS = {
  kerchiefs: { gain: 0.13, carry: 130, takes: 3 },
  petals: { gain: 0.09, carry: 90, takes: 2 },
} satisfies Sounds;
export const STREET_HEARD: FestiveVoices<StreetSound> = {
  'street-hymn': { loop: 'bandHymn' },
  'street-peal': { loop: 'peal' },
  'street-altar': { shot: 'handbells' },
  'street-kerchiefs': { shot: 'kerchiefs' },
};
export const STREET_TAPS: FestiveAnswers<StreetTap> = {
  // Somebody calls out and all of them answer, with their handkerchiefs up.
  'street-viva': [
    { name: 'viva' },
    { name: 'kerchiefs', after: 1.1 },
    { name: 'petals', after: 0.2 },
  ],
  // The crowd's own cheer comes with it (events.ts `cheerOf`).
  'street-wave': [{ name: 'kerchiefs', after: 0.15 }],
  'street-candles': [{ name: 'flame' }, { name: 'flame', after: 0.7, gain: 0.6, rate: 1.15 }, { name: 'flame', after: 1.5, gain: 0.4, rate: 0.9 }], // prettier-ignore
  'street-petals': [{ name: 'petals' }, { name: 'petals', after: 1.1, gain: 0.8 }, { name: 'petals', after: 2.2, gain: 0.6 }], // prettier-ignore
};
