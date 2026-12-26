/**
 * The grounds that no map has (`<city>.grounds.json`, SPEC.md §4): how they look from straight above,
 * and who is out on them. The tiles already have what of them is grass, water, trees and roofs
 * (raster/grounds.ts); this lies over that, and is fetched only in a city that has any. Each kind has
 * files of its own, a drawing in `draws` and its people and animals in `troops`.
 */
import type { CameraState, Grounds as Laid } from '@atlas/shared';
import { characterMeters, isFar } from '../characters';
import { OPEN_LOOK } from '../shaders/grounds/open';
import type { Drawing } from '../drawings/frame';
import { Ground, meet, type Box } from '../fields/land';
import type { LngLatBounds } from '../life/procession';
import type { skyAnchor } from '../life/sky';
import type { LngLat, Troop } from '../wildlife/scene';
import { Troops } from '../wildlife/troops';
import { courseOf, Mowing } from './course';
import type { Taken } from '../fields';
import { Golfers } from './golfers';
import { PondLife } from './pond-life';
import { Banks } from './ponds';
import { around, insideOf } from './sheet';
import { Fills } from './landfill';
import { Open, type OpenDay } from './open';
import { Tilling } from './tilled';

export class Grounds extends Troops {
  protected readonly troops: readonly Troop[];
  private readonly draws: readonly Drawing[];
  private readonly ground: Ground;
  private readonly open: Open;

  constructor(anchor: ReturnType<typeof skyAnchor>, laid: Laid) {
    super();
    const ground = (this.ground = new Ground(anchor));
    const courses = laid.courses.map((course) => courseOf(course, ground));
    const tilling = new Tilling(laid.tilled ?? [], ground);
    this.draws = [new Banks(laid.ponds, ground).draw, tilling.draw];
    const [mowing, fills] = [new Mowing(courses, ground), new Fills(laid.landfills ?? [], ground)];
    const open = (this.open = new Open(laid.open, ground));
    this.lawns = (...given) => {
      open.draw(...given);
      mowing.draw(...given);
      fills.draw(...given);
    };
    const fields = (laid.tilled ?? []).map(({ ring }) => ring),
      yards = (laid.landfills ?? []).map(({ yard }) => yard),
      country = (laid.open?.fields ?? []).map(({ ring }) => ring);
    this.troops = [
      new Golfers(courses, ground),
      new PondLife(
        laid.ponds.map(({ ring }) => ring),
        ground,
      ),
      tilling,
      open,
    ];
    const rings = [...fields, ...yards, ...country].map((ring) =>
      ring.map((at) => ground.meters(at)),
    );
    const boxes = rings.map((ring) => around(ring));
    this.named = [...fields.map(() => 'large-fields' as const), ...yards.map(() => 'landfill' as const), ...country.map(() => 'open-country' as const)]; // prettier-ignore
    this.taken = {
      boxes,
      holds: (at) => {
        const [x, y] = ground.meters(at);
        return boxes.some((box, i) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(rings[i]!, x, y) > 0); // prettier-ignore
      },
    };
  }

  /** What day it is, and how much rain runs off, for the open country: also while nobody is out there. */
  goesBy(now: OpenDay) {
    this.open.now = now;
  }
  /** How high the crops of the open country stand at a place, m, where the map leans. */
  tallAt(at: LngLat) {
    return this.open.tallAt(at);
  }
  /** What is heard of them for as long as it is there. */
  get places() {
    return this.open.places;
  }

  /** Where there are no farms: the large fields, and the bare ground of a landfill. */
  readonly taken: Taken;

  /** What the ring of each of `taken` is called in the legend. */
  private readonly named: readonly ('large-fields' | 'landfill' | 'open-country')[];
  /** What the legend lists of them in a view, if they are drawn there (drawing.ts). */
  names([west, south, east, north]: LngLatBounds, camera: CameraState) {
    if (!this.named.length || characterMeters(camera) > OPEN_LOOK.far) return [];
    const { ground, named, taken } = this;
    const view: Box = [...ground.meters([west, north]), ...ground.meters([east, south])];
    const far = isFar(camera);
    const names = named.filter((name, i) => (!far || name === 'open-country') && meet(taken.boxes[i]!, view)); // prettier-ignore
    return [...new Set(names), ...(this.open.cornIn(view) ? (['corn'] as const) : [])];
  }

  /** What of them has a look of its own in the sun, and is drawn over it (drawings/sunshine.ts). */
  readonly lawns: Drawing;
  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
