import type { Build } from '../dsp';
import type { STREET_LOOPS, STREET_SHOTS } from './street';

export const STREET_LOOP_BUILDS: Record<keyof typeof STREET_LOOPS, Build> = {};
export const STREET_SHOT_BUILDS: Record<keyof typeof STREET_SHOTS, Build> = {};
