/** Bats that leave the big trees at sunset and circle the streetlights (SPEC.md §4 "Wildlife"). */
import type { Troop, Wild, WildScene } from './scene';

export class Bats implements Troop {
  update(_scene: WildScene): Wild {
    return {};
  }
  clear() {}
}
