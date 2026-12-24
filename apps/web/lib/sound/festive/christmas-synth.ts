import type { Build } from '../dsp';
import type { CHRISTMAS_LOOPS, CHRISTMAS_SHOTS } from './christmas';

export const CHRISTMAS_LOOP_BUILDS: Record<keyof typeof CHRISTMAS_LOOPS, Build> = {};
export const CHRISTMAS_SHOT_BUILDS: Record<keyof typeof CHRISTMAS_SHOTS, Build> = {};
