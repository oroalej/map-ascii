import type { Build } from '../dsp';
import type { UNDAS_LOOPS, UNDAS_SHOTS } from './undas';

export const UNDAS_LOOP_BUILDS: Record<keyof typeof UNDAS_LOOPS, Build> = {};
export const UNDAS_SHOT_BUILDS: Record<keyof typeof UNDAS_SHOTS, Build> = {};
