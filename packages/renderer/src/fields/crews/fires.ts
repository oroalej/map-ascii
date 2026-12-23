/** Small fires of rice straw, whose smoke goes with the wind (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Fires implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
