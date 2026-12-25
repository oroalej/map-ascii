/** Christmas: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { ChristmasSound, ChristmasTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const CHRISTMAS_LOOPS = {
  /** Children at a gate, with tambourines of bottle caps, a can for a drum and a triangle. */
  caroling: { gain: 0.2, carry: 60, takes: 3 },
  /** A violin and a guitar for the pastoras, and somebody who claps. */
  pastoras: { gain: 0.2, carry: 70 },
  /** Straps of little bells, shaken in time. */
  sleighBells: { gain: 0.07, carry: 60 },
  /** Discs of shell that touch in the wind. */
  capiz: { gain: 0.07, carry: 90 },
} satisfies Sounds;
export const CHRISTMAS_SHOTS = {
  carolVerse: { gain: 0.18, carry: 120, takes: 3 },
  parolChime: { gain: 0.2, carry: 120, takes: 3 },
} satisfies Sounds;

export const CHRISTMAS_HEARD: FestiveVoices<ChristmasSound> = {
  carolers: { loop: 'caroling' },
  // Its music box plays wherever the season has a tree (mix.ts).
  'christmas-tree': { loop: 'sleighBells' },
  parols: { loop: 'capiz' },
  'rice-cakes': { loop: 'sizzle', gain: 0.6 },
  // From the open doors, before day.
  'dawn-mass': { loop: 'openMass', gain: 0.6 },
  // Families who talk and laugh at their tables.
  'christmas-feast': { loop: 'crowd', gain: 0.7 },
  'dawn-bell': { shot: 'bell', gain: 0.6 },
  pastoras: { loop: 'pastoras' },
  'house-parol': { shot: 'parolChime' },
};
export const CHRISTMAS_TAPS: FestiveAnswers<ChristmasTap> = {
  // One lantern after the other joins in.
  parol: [
    { name: 'parolChime' },
    { name: 'parolChime', after: 0.7, gain: 0.7, rate: 1.122 },
    { name: 'parolChime', after: 1.4, gain: 0.5, rate: 1.335 },
  ],
  // The light runs up it, and bursts out of the star.
  'christmas-tree': [
    { name: 'parolChime' },
    { name: 'parolChime', after: 0.5, rate: 1.335 },
    { name: 'parolChime', after: 1, rate: 1.498 },
    { name: 'cheer', after: 1.5, gain: 0.7 },
  ],
  carolers: [{ name: 'carolVerse' }, { name: 'coins', after: 5.8 }],
  'rice-cakes': [
    { name: 'flame', rate: 0.7 },
    { name: 'vendorBell', after: 0.25 },
  ],
  pastoras: [{ name: 'cheer' }, { name: 'parolChime', after: 0.4, gain: 0.8 }],
  crib: [{ name: 'parolChime', rate: 0.75 }],
  'christmas-feast': [{ name: 'cheer' }, { name: 'parolChime', after: 0.5 }],
};
