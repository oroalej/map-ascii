/**
 * Height for whoever moves, on a map that leans (tilt.ts). Loaded once somebody tilts it: what is seen
 * from straight above needs none of it (atlas/modules.ts `loadStand`).
 */
import type * as All from './index';

export { bodyForm, craftForm, liftedForm, limbForm, personForm } from './forms';
export { awayOf, type Form, hideStanding, standUp, tellStanding } from './up';
export type Stand = typeof All;
