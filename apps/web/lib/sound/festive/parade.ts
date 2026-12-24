/** The parade: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { ParadeSound, ParadeTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const PARADE_LOOPS = {} satisfies Sounds;
export const PARADE_SHOTS = {} satisfies Sounds;
export const PARADE_HEARD: FestiveVoices<ParadeSound> = {};
export const PARADE_TAPS: FestiveAnswers<ParadeTap> = {};
