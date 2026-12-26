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
import type { Taken } from '../fields';
import { Banks } from './ponds';
import { around, insideOf } from './sheet';
import { Power } from './power';
import { PowerPeople } from './power/people';
import { RoadWork } from './roadwork';
import { Tilling } from './tilled';

export class Grounds extends Troops {
  protected readonly troops: readonly Troop[];
  private readonly draws: readonly Drawing[];

  constructor(anchor: ReturnType<typeof skyAnchor>, laid: Laid) {
    super();
    const ground = new Ground(anchor);
    const courses = laid.courses.map((course) => courseOf(course, ground));
    const tilling = new Tilling(laid.tilled ?? [], ground);
    this.power = new PowerPeople(laid.stations ?? [], ground);
    this.steel = new Power(laid.stations ?? [], laid.lines ?? [], ground);
    this.draws = [new Mowing(courses, ground).draw, new Banks(laid.ponds, ground).draw, tilling.draw]; // prettier-ignore
    this.troops = [tilling, new RoadWork(laid.roads ?? [], ground), this.power];
    const rings = [...(laid.tilled ?? []).map(({ ring }) => ring), ...(laid.landfills ?? []).map(({ yard }) => yard)].map((ring) => ring.map((at) => ground.meters(at))); // prettier-ignore
    const boxes = rings.map((ring) => around(ring));
    this.taken = {
      boxes,
      holds: (at) => {
        const [x, y] = ground.meters(at);
        return boxes.some((box, i) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(rings[i]!, x, y) > 0); // prettier-ignore
      },
    };
  }

  /** Where there are no farms: the large fields, and the bare ground of a landfill. */
  readonly taken: Taken;

  /** What stands there, over whatever else does: called for once in a frame (drawings.ts). */
  private readonly steel: Power;
  private readonly power: PowerPeople;
  /** What hums there. */
  get places() {
    return this.power.places;
  }
  stand: Drawing = (...given) => this.steel.draw(...given);
  /** Gravel, which the sun makes no fuller, so that what stands on it can be told apart. */
  calm: Drawing = (...given) => this.steel.lay(...given);

  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
