/** Maya birds on the ripe rice and round its scarecrow, and on what the reapers leave (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Mayas implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
