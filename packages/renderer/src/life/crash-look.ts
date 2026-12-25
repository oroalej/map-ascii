/**
 * What there is to see and hear where two vehicles have bumped (SPEC.md §4 "Road accidents"), beside
 * what everyone on the street has: the damage, the bed of the tow truck, and what lies about. Set by
 * life/crash.ts; drawn in drawings/wreck.ts, and heard in apps/web/lib/sound/accidents.ts.
 */
import type { VehicleLamps } from './lamps';
import type { CraftType } from './vehicles';

/** What a bump has done to a vehicle, from the moment they touch, for as long as it is around. */
export type Wreck = {
  /** Which end of it is crushed. */
  end: 'nose' | 'tail';
  /** How long ago they touched, s. */
  since: number;
  /** How much steam comes out from under its hood, 0-1; absent when none does. */
  steam?: number;
};

/** A car on the bed of a tow truck, or on its way up: where its middle is, seen from the truck's. */
export type Towed = {
  vehicle: CraftType;
  paint: number;
  /** Whose looks it has: the same as it had on the street (`inspectionId`, or else `drawSeed`). */
  look?: number;
  /** m behind the middle of the truck, and m to the right of it. */
  back: number;
  right: number;
  /** How far it is turned from the way the truck faces, radians clockwise. */
  turn: number;
  wreck?: Wreck;
  lamps?: VehicleLamps;
};
/** What a tow truck is at. Its bed slides back off its frame, comes down to the street, and returns. */
export type Towing = {
  /** How far the bed is out: 0 home on its frame, 1 all the way back and its end on the street. */
  bed: number;
  /** The hook on its cable, as `Towed` counts; absent while it is wound up. */
  hook?: { back: number; right: number };
  /** Its winch pulls. */
  winds?: true;
  load?: Towed;
};
/** How far back the bed of a tow truck slides, m, and where its front and its end are at home, m behind its middle. */
export const TOW_BED = { slides: 3.2, front: -1.5, end: 3.75 } as const;
