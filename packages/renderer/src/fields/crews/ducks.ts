/** A flock of ducks that flows over the stubble like one shape, with its herder behind it (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Ducks implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
