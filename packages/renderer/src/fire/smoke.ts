/** The smoke of a burning house, which the wind carries off, and the steam once water comes down on it. */
import type { Blaze } from './blaze';
import type { Cells } from './cells';
import type { Blow, View } from './view';

export class Smoke {
  /** On by `dt` s. `blow`: the wind so many m east and south of the house. */
  step(blaze: Blaze, dt: number, blow: Blow) {
    void [blaze, dt, blow];
  }
  draw(cells: Cells, blaze: Blaze, view: View) {
    void [cells, blaze, view];
  }
  clear() {}
}
