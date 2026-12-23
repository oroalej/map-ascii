/** Whoever rakes the palay that dries along the roads, and sweeps it up before the rain (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Drying implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
