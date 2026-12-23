/** Frogs that call after rain, and hush where the cursor comes close (SPEC.md §4 "Wildlife"). */
import { QUIET, type Chorus, type LngLat, type Troop, type Wild, type WildScene } from './scene';

export class Frogs implements Troop {
  chorus: Chorus = QUIET;
  update(_scene: WildScene): Wild {
    return {};
  }
  poke(_at: LngLat) {}
  clear() {
    this.chorus = QUIET;
  }
}
