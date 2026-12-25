/** New Year: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { NewYearSound, NewYearTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const NEW_YEAR_LOOPS = {
  /** The whole city from afar: one thud rolls into the next, with air between them. */
  cityBooms: { gain: 0.34, carry: 4000 },
  /** A string of firecrackers that runs off, and the sparks of a fountain: dry ticks, no hiss. */
  crackers: { gain: 0.2, carry: 170, takes: 2 },
  fizz: { gain: 0.085, carry: 60 },
} satisfies Sounds;
export const NEW_YEAR_SHOTS = {
  /** Paper horns, each of its own size. */
  torotot: { gain: 0.15, carry: 130, takes: 5 },
  /** Pots and lids beaten with a ladle. */
  potBang: { gain: 0.15, carry: 120, takes: 3 },
  /** A crowd shouts one number. */
  countdown: { gain: 0.24, carry: 320, takes: 3 },
  /** A stroke of a broom of coconut ribs. */
  twigs: { gain: 0.09, carry: 45, takes: 3 },
} satisfies Sounds;
export const NEW_YEAR_HEARD: FestiveVoices<NewYearSound> = {
  'new-year-booms': { loop: 'cityBooms' },
  'new-year-burst': { shot: 'burst', gain: 0.8 },
  'new-year-rocket': { shot: 'launch', gain: 0.8 },
  'new-year-string': { loop: 'crackers' },
  'new-year-fizz': { loop: 'fizz' },
  'new-year-horn': { shot: 'torotot' },
  'new-year-pots': { shot: 'potBang' },
  'new-year-count': { shot: 'countdown' },
  // The first of it, as the year is over; what comes after are cheers here and there.
  'new-year-roar': { shot: 'newYearRoar', gain: 1.3 },
  'new-year-cheer': { shot: 'cheer', gain: 1.3 },
  'new-year-bell': { shot: 'bell', gain: 0.8 },
  'new-year-broom': { shot: 'twigs' },
};
/** What burns is heard as long as it does; a click only strikes the match. */
export const NEW_YEAR_TAPS: FestiveAnswers<NewYearTap> = {
  'new-year-fountain': [{ name: 'flame' }],
  'new-year-wheel': [{ name: 'flame', rate: 1.25 }],
  'new-year-rocket': [{ name: 'flame', rate: 1.5, gain: 0.6 }],
  'new-year-string': [{ name: 'flame', rate: 1.4, gain: 0.8 }],
  'new-year-horns': [
    { name: 'torotot', who: 0 },
    { name: 'torotot', who: 3, after: 0.32, gain: 0.8 },
    { name: 'torotot', who: 2, after: 0.75, gain: 0.7 },
    { name: 'torotot', who: 4, after: 1.35, gain: 0.8 },
    { name: 'torotot', who: 1, after: 2.1, gain: 0.6 },
  ],
  'new-year-pots': [
    { name: 'potBang', who: 0 },
    { name: 'potBang', who: 1, rate: 1.15, after: 0.55, gain: 0.7 },
    { name: 'potBang', who: 2, after: 1.9, gain: 0.8 },
  ],
};
