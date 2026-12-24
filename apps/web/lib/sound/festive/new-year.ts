/** New Year: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { NewYearSound, NewYearTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const NEW_YEAR_LOOPS = {} satisfies Sounds;
export const NEW_YEAR_SHOTS = {} satisfies Sounds;
export const NEW_YEAR_HEARD: FestiveVoices<NewYearSound> = {};
export const NEW_YEAR_TAPS: FestiveAnswers<NewYearTap> = {};
