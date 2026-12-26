/**
 * The grounds that no map has (`<city>.grounds.json`, SPEC.md §4): how they look from straight above,
 * and who is out on them. The tiles already have what of them is grass, water, trees and roofs
 * (raster/grounds.ts); this lies over that, and is fetched only in a city that has any. Each kind has
 * files of its own, a drawing in `draws` and its people and animals in `troops`.
 */
import type { CameraState, Grounds as Laid } from '@atlas/shared';
import { isFar } from '../characters';
import type { Drawing } from '../drawings/frame';
import { Ground, meet, type Box } from '../fields/land';
import type { LngLatBounds } from '../life/procession';
import type { skyAnchor } from '../life/sky';
import type { Troop } from '../wildlife/scene';
import { Troops } from '../wildlife/troops';
import { courseOf, Mowing } from './course';
import type { Taken } from '../fields';
import { Golfers } from './golfers';
import { PondLife } from './pond-life';
import { Banks } from './ponds';
import { around, insideOf } from './sheet';
import { Cleared } from './building-ground';
import { Fills } from './landfill';
import { Tilling } from './tilled';

export class Grounds extends Troops {
  protected readonly troops: readonly Troop[];
  private readonly draws: readonly Drawing[];
  private readonly ground: Ground;

  constructor(anchor: ReturnType<typeof skyAnchor>, laid: Laid) {
    super();
    const ground = (this.ground = new Ground(anchor));
    const courses = laid.courses.map((course) => courseOf(course, ground));
    const tilling = new Tilling(laid.tilled ?? [], ground);
    this.draws = [new Banks(laid.ponds, ground).draw, tilling.draw];
    const { landfills = [], sites = [] } = laid;
    const [mowing, fills, cleared] = [new Mowing(courses, ground), new Fills(landfills, ground), new Cleared(sites, ground)]; // prettier-ignore
    this.lawns = (...given) => {
      mowing.draw(...given);
      fills.draw(...given);
      cleared.draw(...given);
    };
    const fields = (laid.tilled ?? []).map(({ ring }) => ring),
      yards = landfills.map(({ yard }) => yard),
      built = sites.map(({ ring }) => ring);
    this.troops = [
      new Golfers(courses, ground),
      new PondLife(
        laid.ponds.map(({ ring }) => ring),
        ground,
      ),
      tilling,
    ];
    const rings = [...fields, ...yards, ...built].map((ring) =>
      ring.map((at) => ground.meters(at)),
    );
    const boxes = rings.map((ring) => around(ring));
    this.named = [...fields.map(() => 'large-fields' as const), ...yards.map(() => 'landfill' as const), ...built.map(() => 'building-ground' as const)]; // prettier-ignore
    this.taken = {
      boxes,
      holds: (at) => {
        const [x, y] = ground.meters(at);
        return boxes.some((box, i) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(rings[i]!, x, y) > 0); // prettier-ignore
      },
    };
  }

  /** Where there are no farms: the large fields, and the bare ground of a landfill or where somebody builds. */
  readonly taken: Taken;

  /** What the ring of each of `taken` is called in the legend. */
  private readonly named: readonly ('large-fields' | 'landfill' | 'building-ground')[];
  /** What the legend lists of them in a view, if they are drawn there (drawing.ts). */
  names([west, south, east, north]: LngLatBounds, camera: CameraState) {
    if (!this.named.length || isFar(camera)) return [];
    const { ground, named, taken } = this;
    const view: Box = [...ground.meters([west, north]), ...ground.meters([east, south])];
    return [...new Set(named.filter((_, i) => meet(taken.boxes[i]!, view)))];
  }

  /** What of them has a look of its own in the sun, and is drawn over it (drawings/sunshine.ts). */
  readonly lawns: Drawing;
  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
