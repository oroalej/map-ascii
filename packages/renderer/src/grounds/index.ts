/**
 * The grounds that no map has (`<city>.grounds.json`, SPEC.md §4): how they look from straight above,
 * and who is out on them. The tiles already have what of them is grass, water, trees and roofs
 * (raster/grounds.ts); this lies over that, and is fetched only in a city that has any. Each kind has
 * files of its own, a drawing in `draws` and its people and animals in `troops`.
 */
import type { Grounds as Laid } from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import { Ground } from '../fields/land';
import type { skyAnchor } from '../life/sky';
import type { Troop } from '../wildlife/scene';
import { Troops } from '../wildlife/troops';
import { courseOf, Mowing } from './course';
import { Golfers } from './golfers';
import { PondLife } from './pond-life';
import { Banks } from './ponds';

export class Grounds extends Troops {
  protected readonly troops: readonly Troop[];
  private readonly draws: readonly Drawing[];

  constructor(anchor: ReturnType<typeof skyAnchor>, laid: Laid) {
    super();
    const ground = new Ground(anchor);
    const courses = laid.courses.map((course) => courseOf(course, ground));
    this.draws = [new Banks(laid.ponds, ground).draw];
    this.lawns = new Mowing(courses, ground).draw;
    this.troops = [
      new Golfers(courses, ground),
      new PondLife(
        laid.ponds.map(({ ring }) => ring),
        ground,
      ),
    ];
  }

  /** What of them has a look of its own in the sun, and is drawn over it (drawings/sunshine.ts). */
  readonly lawns: Drawing;
  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
