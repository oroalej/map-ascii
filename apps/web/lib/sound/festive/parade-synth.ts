import type { Build } from '../dsp';
import type { PARADE_LOOPS, PARADE_SHOTS } from './parade';

export const PARADE_LOOP_BUILDS: Record<keyof typeof PARADE_LOOPS, Build> = {};
export const PARADE_SHOT_BUILDS: Record<keyof typeof PARADE_SHOTS, Build> = {};
