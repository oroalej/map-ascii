import type { Build } from '../dsp';
import type { RIVER_LOOPS, RIVER_SHOTS } from './river';

export const RIVER_LOOP_BUILDS: Record<keyof typeof RIVER_LOOPS, Build> = {};
export const RIVER_SHOT_BUILDS: Record<keyof typeof RIVER_SHOTS, Build> = {};
