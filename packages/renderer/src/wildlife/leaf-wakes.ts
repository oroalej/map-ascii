/**
 * Vehicles that go through the leaves along a curb (SPEC.md §4 "Leaf drifts"): some fly up behind
 * them, and for a while fewer lie there.
 */
import type { GridPlacement } from '../grid';
import type { WakePoint } from '../life/drifts';
import type { Troop, Wild, WildScene } from './scene';

export class LeafWakes implements Troop {
  readonly today = true;
  update(_scene: WildScene): Wild {
    return {};
  }
  /** What the drifts' shader is given. */
  project(_grid: GridPlacement): readonly WakePoint[] {
    return [];
  }
  clear() {}
}
