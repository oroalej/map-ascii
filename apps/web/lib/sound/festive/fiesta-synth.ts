import type { Build } from '../dsp';
import type { FIESTA_LOOPS, FIESTA_SHOTS } from './fiesta';

export const FIESTA_LOOP_BUILDS: Record<keyof typeof FIESTA_LOOPS, Build> = {};
export const FIESTA_SHOT_BUILDS: Record<keyof typeof FIESTA_SHOTS, Build> = {};
