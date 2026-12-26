/**
 * The grounds that no map has (`<city>.grounds.json`, SPEC.md §4): how they look from straight above,
 * and who is out on them. The tiles already have what of them is grass, water, trees and roofs
 * (raster/grounds.ts); this lies over that, and is fetched only in a city that has any. Each kind has
 * files of its own, a drawing in `draws` and its people and animals in `troops`.
 */
import type { CameraState, Grounds as Laid } from '@atlas/shared';
import { isFar } from '../characters';
import type { Drawing } from '../drawings/frame';
import { Ground, meet, type Box, type Spot } from '../fields/land';
import { bandOf } from '../fields/way';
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
import { Power } from './power';
import { PowerPeople } from './power/people';
import { RoadWork } from './roadwork';
import { Tilling } from './tilled';

/** What the legend calls them. */
type Name = 'large-fields' | 'landfill' | 'power-station' | 'closed-road';
/** One of them: its outline, m, and since when it is there. */
type Part = { name: Name; ring: Spot[]; box: Box; since: number };
/** How far beside a road that isn't open yet nothing is grown, m. */
const VERGE = 1.5;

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
    const [mowing, fills] = [new Mowing(courses, ground), new Fills(laid.landfills ?? [], ground)];
    this.power = new PowerPeople(laid.stations ?? [], ground);
    const steel = new Power(laid.stations ?? [], laid.lines ?? [], ground);
    this.stand = steel.draw;
    this.lawns = (...given) => {
      mowing.draw(...given);
      fills.draw(...given);
      steel.lay(...given);
    };
    this.troops = [
      new Golfers(courses, ground),
      new PondLife(
        laid.ponds.map(({ ring }) => ring),
        ground,
      ),
      tilling,
      new RoadWork(laid.roads ?? [], ground),
      this.power,
    ];
    const meters = (places: readonly LngLat[]) => places.map((at) => ground.meters(at));
    const those = (name: Name, all: readonly LngLat[][], since = -Infinity): Part[] =>
      all.map((places) => {
        const ring = meters(places);
        return { name, ring, box: around(ring), since };
      });
    const { tilled = [], landfills = [], stations = [], roads = [] } = laid;
    this.parts = [
      ...those('large-fields', tilled.map(({ ring }) => ring)),
      ...those('landfill', landfills.map(({ yard }) => yard)),
      ...those('power-station', stations.flatMap(({ yard, gravel }) => [yard, ...gravel])),
      ...roads.map(({ line, wide, from = -Infinity }): Part => {
        const ring = bandOf(meters(line), wide / 2 + VERGE);
        return { name: 'closed-road', ring, box: around(ring), since: from };
      }),
    ]; // prettier-ignore
    this.taken = this.takenBy(this.parts);
  }

  /** All that no farm lies on. */
  private readonly parts: readonly Part[];
  /** Those there are in the year that the map shows. */
  private there: readonly Part[] = [];
  /** Where there are no farms: the large fields, the bare ground of a landfill, a power station and a road that isn't open yet. Another one once there are others of them. */
  taken: Taken;
  private takenBy(parts: readonly Part[]): Taken {
    this.there = parts;
    return {
      boxes: parts.map(({ box }) => box),
      holds: (at) => {
        const [x, y] = this.ground.meters(at);
        return parts.some(({ box, ring }) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(ring, x, y) > 0); // prettier-ignore
      },
    };
  }
  /** The year that the map shows, or today. */
  private year: number | undefined;
  in(year: number | undefined): this {
    if (year === this.year) return this;
    this.year = year;
    const parts = this.parts.filter(({ since }) => year === undefined || since <= year);
    if (parts.length !== this.there.length) this.taken = this.takenBy(parts);
    return this;
  }

  /** What the legend lists of them in a view, if they are drawn there (drawing.ts). */
  names([west, south, east, north]: LngLatBounds, camera: CameraState) {
    if (!this.there.length || isFar(camera)) return [];
    const { ground, there } = this;
    const view: Box = [...ground.meters([west, north]), ...ground.meters([east, south])];
    return [...new Set(there.filter(({ box }) => meet(box, view)).map(({ name }) => name))];
  }

  /** What of them has a look of its own in the sun, and is drawn over it (drawings/sunshine.ts). */
  readonly lawns: Drawing;
  /** What stands there, over whatever else does: called for once in a frame (drawings.ts). */
  readonly stand: Drawing;
  private readonly power: PowerPeople;
  /** What hums there. */
  get places() {
    return this.power.places;
  }

  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
