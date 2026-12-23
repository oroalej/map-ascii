/** A row of people that cuts rice, corn or cane, and what they leave behind them (SPEC.md §4 "Rice plots"). */
import type { Crew, FieldScene, Harvest } from '../scene';

export class Reapers implements Crew {
  update(_scene: FieldScene): Harvest {
    return {};
  }
  clear() {}
}
