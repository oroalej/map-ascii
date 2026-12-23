/** A row of people that plants rice, stepping backward across the water (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Planters implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
