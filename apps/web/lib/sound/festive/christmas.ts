/** Christmas: its own sounds, and what each part and each click is heard as (festive.ts of the renderer). */
import type { ChristmasSound, ChristmasTap } from '@atlas/renderer';
import type { FestiveAnswers, FestiveVoices, Sounds } from './types';

export const CHRISTMAS_LOOPS = {} satisfies Sounds;
export const CHRISTMAS_SHOTS = {} satisfies Sounds;
export const CHRISTMAS_HEARD: FestiveVoices<ChristmasSound> = {};
export const CHRISTMAS_TAPS: FestiveAnswers<ChristmasTap> = {};
