/** Water let into one paddy after another, and the carabao that plows them (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Till implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
