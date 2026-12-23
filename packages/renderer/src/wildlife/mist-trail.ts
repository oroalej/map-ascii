/**
 * The way the cursor has cleared through the dawn's mist on the water (SPEC.md §4 "Dawn mist"), kept
 * on the ground: it stays where it was made however the map moves.
 */
import type { GridPlacement } from '../grid';
import type { LngLat } from './scene';

export class MistTrail {
  /** The cursor is over `at` now, ms, or nowhere. */
  move(_at: LngLat | undefined, _now: number, _zoom: number) {}
  /** A click there blows a round clear. */
  clearing(_at: LngLat, _now: number, _zoom: number) {}
  /** Whether it changes from one frame to the next. */
  lively(_now: number): boolean {
    return false;
  }
  /** What the ground's shader is given. */
  project(_grid: GridPlacement, _now: number): readonly unknown[] {
    return [];
  }
  clear() {}
}
