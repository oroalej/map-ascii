/** All Saints and All Souls: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { UndasSound, UndasTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const UNDAS_LOOPS = {} satisfies Sounds;
export const UNDAS_SHOTS = {} satisfies Sounds;
export const UNDAS_HEARD: FestiveVoices<UndasSound> = {};
export const UNDAS_TAPS: FestiveAnswers<UndasTap> = {};
