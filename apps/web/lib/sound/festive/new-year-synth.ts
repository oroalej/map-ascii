import type { Build } from '../dsp';
import type { NEW_YEAR_LOOPS, NEW_YEAR_SHOTS } from './new-year';

export const NEW_YEAR_LOOP_BUILDS: Record<keyof typeof NEW_YEAR_LOOPS, Build> = {};
export const NEW_YEAR_SHOT_BUILDS: Record<keyof typeof NEW_YEAR_SHOTS, Build> = {};
