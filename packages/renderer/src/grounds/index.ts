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
import { Ground, meet, type Box, type Spot } from '../fields/land';
import { bandOf } from '../fields/way';
import type { AheadLink } from '../optional-programs';
import type { LngLatBounds } from '../life/procession';
import type { skyAnchor } from '../life/sky';
import type { LngLat, Troop } from '../wildlife/scene';
import { Troops } from '../wildlife/troops';
import { courseOf, Mowing } from './course';
import type { Taken } from '../fields';
import { Mounds } from './forest';
import { Tenders } from './forest/tenders';
import { Gardens } from './garden';
import { gardenPlan, SAND } from './garden/layout';
import { Visitors } from './garden/visitors';
import { Golfers } from './golfers';
import { PondLife } from './pond-life';
import { Banks } from './ponds';
import { around, insideOf } from './sheet';
import { Cleared } from './building-ground';
import { Fills } from './landfill';
import { Pools } from './springs';
import { Bathers } from './springs/bathers';
import { Bath } from './springs/plan';
import { Open, type OpenDay } from './open';
import { Studs } from './studs';
import { Power } from './power';
import { PowerPeople } from './power/people';
import { dayOf, linkRebuilt, Rebuilt, streetOf } from './rebuilt';
import { Rebuilders } from './rebuilt/crew';
import { RoadWork } from './roadwork';
import { layRoads } from './roadwork/layout';
import { Slabs } from './roadwork/paving';
import { Tilling } from './tilled';
import { AtWorks } from './works';

/** What the legend calls them. */
type Name =
  | 'large-fields'
  | 'open-country'
  | 'landfill'
  | 'building-ground'
  | 'machine-yard'
  | 'power-yard'
  | 'loading-yard'
  | 'works'
  | 'power-station'
  | 'closed-road'
  | 'road-lights'
  | 'maze'
  | 'playground'
  | 'young-forest';
/** One of them, and its outline, m. */
type Part = { name: Name; ring: Spot[]; box: Box };
/** How far beside a road that isn't open yet nothing is grown, m. */
const VERGE = 1.5;

const playground = ([x, y]: Spot): Part => {
  const ring: Spot[] = [[x - SAND, y - SAND], [x + SAND, y - SAND], [x + SAND, y + SAND], [x - SAND, y + SAND]]; // prettier-ignore
  return { name: 'playground', ring, box: around(ring) };
};

export class Grounds extends Troops {
  protected readonly troops: readonly Troop[];
  private readonly draws: readonly Drawing[];
  private readonly ground: Ground;
  private readonly open: Open;
  /** The programs of what a zoom is most likely to meet, for `linkAhead`. */
  readonly ahead: readonly AheadLink[];

  constructor(anchor: ReturnType<typeof skyAnchor>, laid: Laid) {
    super();
    const ground = (this.ground = new Ground(anchor));
    const courses = laid.courses.map((course) => courseOf(course, ground));
    const tilling = new Tilling(laid.tilled ?? [], ground);
    this.draws = [new Banks(laid.ponds, ground).draw, tilling.draw];
    const baths = (laid.springs ?? []).map((springs) => new Bath(springs, ground));
    const pools = new Pools(baths, ground);
    const [mowing, cleared, fills] = [
      new Mowing(courses, ground),
      new Cleared(laid.sites ?? [], ground),
      new Fills(
        laid.landfills ?? [],
        laid.depots ?? [],
        laid.docks ?? [],
        laid.works ?? [],
        ground,
      ),
    ];
    const open = (this.open = new Open(laid.open, ground));
    this.power = new PowerPeople(laid.stations ?? [], ground);
    const steel = new Power(laid.stations ?? [], laid.lines ?? [], ground);
    const atWorks = (this.works = new AtWorks(laid.works ?? [], ground));
    const plans = (laid.gardens ?? []).map((garden) => gardenPlan(garden, ground));
    const [gardens, mounds] = [new Gardens(plans, ground), new Mounds(laid.forests ?? [], ground)];
    const streets = (laid.streets ?? []).map((street) => streetOf(street, ground));
    const [day, roads] = [() => this.day, laid.roads ?? []];
    const works = dayOf(day);
    const rebuilt = new Rebuilt(streets, ground, works);
    this.ahead = streets.length ? [linkRebuilt] : [];
    // Each road that they pave has a crew and barriers of its own.
    const paved = roads.filter((road) => road.paving);
    const slabs = new Slabs(paved.map((road) => ({ way: layRoads([road], (at) => ground.meters(at)).site!.way, wide: road.wide, paving: road.paving! })), ground, day); // prettier-ignore
    this.byways = slabs.far;
    this.studs = new Studs(laid.studs ?? [], ground);
    this.stand = (...given) => {
      steel.draw(...given);
      rebuilt.stand(...given);
      mounds.stand(...given);
      gardens.stand(...given);
      atWorks.draw(...given);
    };
    this.lawns = (...given) => {
      open.draw(...given);
      mowing.draw(...given);
      fills.draw(...given);
      pools.draw(...given);
      cleared.draw(...given);
      steel.lay(...given);
      slabs.draw(...given);
      rebuilt.lay(...given);
      mounds.draw(...given);
      gardens.lay(...given);
    };
    this.troops = [
      new Golfers(courses, ground),
      new PondLife(
        laid.ponds.map(({ ring }) => ring),
        ground,
      ),
      tilling,
      new Bathers(baths, ground),
      open,
      new RoadWork(
        roads.filter((road) => !road.paving),
        ground,
      ),
      ...paved.map((road, i) => new RoadWork([road], ground, day, i + 1)),
      new Rebuilders(streets, ground, works),
      this.power,
      atWorks,
      new Visitors(plans, ground),
      new Tenders(laid.forests ?? [], ground),
    ];
    const meters = (places: readonly LngLat[]) => places.map((at) => ground.meters(at));
    const those = (name: Name, all: readonly LngLat[][]): Part[] =>
      all.map((places) => {
        const ring = meters(places);
        return { name, ring, box: around(ring) };
      });
    const { tilled = [], landfills = [], depots = [], docks = [], stations = [], sites = [], forests = [], works: yards = [] } = laid; // prettier-ignore
    this.parts = [
      ...those('large-fields', tilled.map(({ ring }) => ring)),
      ...those('open-country', (laid.open?.fields ?? []).map(({ ring }) => ring)),
      ...those('landfill', landfills.map(({ yard }) => yard)),
      ...those('building-ground', sites.map(({ ring }) => ring)),
      ...depots.flatMap(({ serves, bare, store }) => those(serves ? 'power-yard' : 'machine-yard', store ? [bare, store] : [bare])),
      ...those('loading-yard', docks.map(({ bare, paved, row }) => bare ?? paved ?? [row.from, row.to, row.to])),
      ...those('works', yards.flatMap(({ bare }) => (bare ? [bare] : []))),
      ...those('power-station', stations.flatMap(({ yard, gravel }) => [yard, ...gravel])),
      ...roads.map(({ line, wide }): Part => {
        const ring = bandOf(meters(line), wide / 2 + VERGE);
        return { name: 'closed-road', ring, box: around(ring) };
      }),
      ...those('young-forest', forests.filter(({ seen, dump }) => seen >= dump).map(({ ring }) => ring)),
      ...those('landfill', forests.filter(({ seen, dump }) => seen < dump).map(({ ring }) => ring)),
      ...plans.flatMap(({ corners, play }): Part[] => [
        { name: 'maze', ring: [...corners], box: around(corners) },
        ...(play ? [playground(play.at)] : []),
      ]),
    ]; // prettier-ignore
    this.among = yards.flatMap(({ bare, things }): Part[] => {
      const ring = meters(things.flatMap(({ at: [lng, lat], to }) => [[lng, lat] as const, ...(to ? [to] : [])]));
      return bare ? [] : [{ name: 'works', ring, box: around(ring) }];
    }); // prettier-ignore
    const { parts } = this;
    this.taken = {
      boxes: parts.map(({ box }) => box),
      holds: (at) => {
        const [x, y] = ground.meters(at);
        return parts.some(({ box, ring }) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(ring, x, y) > 0); // prettier-ignore
      },
    };
  }

  /** The day that works on them have come to (since 1970): none in an earlier year. */
  day?: number | undefined;

  /** What day it is, and how much rain runs off, for the open country: also while nobody is out there. */
  goesBy(now: OpenDay) {
    this.open.now = now;
  }
  /** How high the crops of the open country stand at a place, m, where the map leans. */
  tallAt(at: LngLat) {
    return this.open.tallAt(at);
  }
  /** All that no farm lies on. */
  private readonly parts: readonly Part[];
  /** What stands among buildings instead, which only the legend asks for. */
  private readonly among: readonly Part[];
  /** Where there are no farms: the large fields, the bare ground of a landfill, a yard of machines or where somebody builds, open country, a power station, a road that isn't open yet, a garden's maze and a young forest. */
  readonly taken: Taken;

  /** What the legend lists of them in a view, if they are drawn there (drawing.ts). */
  names([west, south, east, north]: LngLatBounds, camera: CameraState) {
    const { ground } = this, parts = [...this.parts, ...this.among]; // prettier-ignore
    if (characterMeters(camera) > OPEN_LOOK.far) return [];
    const view: Box = [...ground.meters([west, north]), ...ground.meters([east, south])];
    const far = isFar(camera);
    const seen = parts.filter(({ box, name }) => (!far || name === 'open-country') && meet(box, view)); // prettier-ignore
    return [...new Set(seen.map(({ name }) => name)), ...(this.open.cornIn(view) ? (['corn'] as const) : []), ...(!far && this.studs.in(view) ? (['road-lights'] as const) : [])]; // prettier-ignore
  }

  /** What of them has a look of its own in the sun, and is drawn over it (drawings/sunshine.ts). */
  readonly lawns: Drawing;
  /** The roads that are built, from where all streets are lines, over those (drawings.ts). */
  readonly byways: Drawing;
  /** The lights in its roads, over all that lies there and all the light on that. */
  readonly studs: Studs;
  /** What stands there, over whatever else does: called for once in a frame (drawings.ts). */
  readonly stand: Drawing;
  private readonly power: PowerPeople;
  private readonly works: AtWorks;
  /** What hums there, and the gullies while they run. */
  get places() {
    return [...this.power.places, ...this.works.places, ...this.open.places];
  }

  /** What lies on the ground, among the other drawings (drawings.ts). */
  draw: Drawing = (...given) => {
    for (const draw of this.draws) draw(...given);
  };
}
