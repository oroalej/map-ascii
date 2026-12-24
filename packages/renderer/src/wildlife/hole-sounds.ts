/**
 * What is heard of a wheel in a pothole (life/potholes.ts): the splash of a full one, and the thump of
 * a dry one. The simulation knows of them; here each is only heard once.
 */
import type { Troop, Wild, WildScene } from './scene';

export class HoleSounds implements Troop {
  readonly today = true;
  update(_scene: WildScene): Wild {
    return {};
  }
  clear() {}
}
