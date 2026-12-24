/** The processions through the streets, and their Masses: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { StreetSound, StreetTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const STREET_LOOPS = {} satisfies Sounds;
export const STREET_SHOTS = {} satisfies Sounds;
export const STREET_HEARD: FestiveVoices<StreetSound> = {};
export const STREET_TAPS: FestiveAnswers<StreetTap> = {};
