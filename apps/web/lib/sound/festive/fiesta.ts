/** The days of the fiesta: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { FiestaSound, FiestaTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const FIESTA_LOOPS = {} satisfies Sounds;
export const FIESTA_SHOTS = {} satisfies Sounds;
export const FIESTA_HEARD: FestiveVoices<FiestaSound> = {};
export const FIESTA_TAPS: FestiveAnswers<FiestaTap> = {};
