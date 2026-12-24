/** All Saints and All Souls: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { UndasSound, UndasTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

/** All of them soft: they are for whoever stands among the graves. */
export const UNDAS_LOOPS = {
  familyPrayer: { gain: 0.16, carry: 22, takes: 2 },
  wicks: { gain: 0.1, carry: 40 },
  nightGuitar: { gain: 0.17, carry: 45, takes: 2 },
} satisfies Sounds;
export const UNDAS_SHOTS = {
  matchStrike: { gain: 0.2, carry: 60 },
  graveBell: { gain: 0.13, carry: 260 },
  prayerEnd: { gain: 0.2, carry: 60, takes: 2 },
} satisfies Sounds;
export const UNDAS_HEARD: FestiveVoices<UndasSound> = {
  'undas-candles': { loop: 'wicks' },
  'undas-family': { loop: 'familyPrayer' },
  'undas-talk': { loop: 'graveTalk' },
  'undas-guitar': { loop: 'nightGuitar' },
  'undas-blessing': { loop: 'rosary', gain: 0.55 },
  'undas-bell': { shot: 'graveBell' },
  'undas-vendor': { shot: 'vendorCall', gain: 0.7 },
  'undas-broom': { shot: 'broom', gain: 0.8 },
};
export const UNDAS_TAPS: FestiveAnswers<UndasTap> = {
  'undas-candle': [{ name: 'matchStrike' }, { name: 'graveBell', after: 0.45, gain: 0.8, rate: 1.5 }], // prettier-ignore
  // The map's own candle is heard as it flares.
  'undas-flame': [{ name: 'graveBell', after: 0.45, gain: 0.8, rate: 1.5 }],
  'undas-prayer': [{ name: 'prayerEnd', after: 0.25 }, { name: 'graveBell', after: 0.1, gain: 0.5, rate: 1.25 }], // prettier-ignore
  'undas-flowers': [
    { name: 'greeting', gain: 0.8 },
    { name: 'coins', after: 0.5, gain: 0.7 },
  ],
};
