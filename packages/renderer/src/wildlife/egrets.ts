/** Egrets that go with a carabao, and ride on it (SPEC.md §4 "Wildlife"). */
import type { LngLat, Troop, Wild, WildScene } from './scene';

export class Egrets implements Troop {
  update(_scene: WildScene): Wild {
    return {};
  }
  poke(_at: LngLat) {}
  clear() {}
}
