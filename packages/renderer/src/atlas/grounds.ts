import { isWorked, reachOf, type BBox, type ClearedGround, type ClosedRoad, type Depot, type Grounds as Laid, type Landfill, type LoadingYard, type Springs, type Works, type YoungForest } from '@atlas/shared'; // prettier-ignore
import type * as GroundsModule from '../grounds';
import type { Grounds } from '../grounds';
import { clearedBy } from '../raster/grounds';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';
import { daysOn } from './year';

/** How far out of view one of them may be when their part is fetched, degrees: about 300 m. */
const SOON = 0.003;
/** From farther up nothing of theirs can be told apart, but for what the tiles have of it. */
const FROM = 14.5;

/** The grounds that no map has (grounds/): golf courses, ponds, large fields, landfills, hot springs, yards of road machines, ground where somebody builds, gardens and the rest, which only who comes near them needs. */
export class GroundsState {
  private module: typeof GroundsModule | undefined;
  private asked = false;
  /** What there is of them in the year on the map, and what that was made from. */
  private all: Grounds | undefined;
  private laid: ReturnType<typeof thereBy> | undefined;
  private era: number | undefined;
  private boxes: readonly BBox[] = [];

  /** What there is of them in the year that the map shows, if the view is near any. */
  now(atlas: AtlasState): Grounds | undefined {
    const { grounds } = atlas.tileCache.source;
    if (!grounds || atlas.camera.zoom < FROM || inPast(atlas)) return undefined;
    if (!this.laid || atlas.timeline.era !== this.era) this.lay(grounds, atlas);
    const [west, south, east, north] = viewBounds(atlas);
    if (!this.boxes.some((box) => box[0] < east && box[2] > west && box[1] < north && box[3] > south)) return undefined; // prettier-ignore
    if (!this.asked && atlas.modules.surfacesLoaded) {
      this.asked = true;
      void import('../grounds').then(
        (module) => {
          this.module = module;
          atlas.drawDirty = true;
        },
        // They stay as the tiles have them.
        () => {},
      );
    }
    if (this.module) this.all ??= new this.module.Grounds(atlas.sky, this.laid!);
    if (this.all) this.all.day = this.day(atlas);
    return this.all;
  }

  /** How fast the fastest of whoever is out on them goes, m/s. */
  get fastest() {
    return this.all?.fastest ?? 0;
  }

  /** Their programs, for `linkAhead`. */
  get ahead() {
    return this.all?.ahead;
  }

  /** Nobody is out on them, whatever the year. */
  clear() {
    this.all?.clear();
  }

  /** Who works at a landfill, in a yard or where trucks are unloaded comes through the city's traffic, from wherever that is (life/landfill/, life/depot/, life/docks/), and builders have trucks of their own (life/building-ground/). */
  private employ({ people, tileCache }: AtlasState) {
    const { grounds } = tileCache.source,
      { landfills, depots, docks, sites } = this.laid!;
    if (
      grounds?.landfills?.length ||
      grounds?.depots?.length ||
      grounds?.docks?.length ||
      grounds?.sites?.some(isWorked)
    )
      people.host.setGrounds({ landfills, depots, docks, sites: sites.filter(isWorked) });
  }

  /** The day that the works on them have come to, that of a month that was picked too; none in an earlier year. */
  day(atlas: AtlasState): number | undefined {
    return atlas.timeline.era === undefined
      ? atlas.year.worksDay + daysOn(atlas, performance.now())
      : undefined;
  }

  private lay(grounds: Laid, atlas: AtlasState) {
    this.era = atlas.timeline.era;
    const laid = thereBy(grounds, this.era);
    const { courses, ponds, tilled = [], landfills, depots, docks, works, sites, springs, open, roads = [], stations = [], lines = [], streets = [], studs = [], gardens = [], forests } = laid; // prettier-ignore
    const same = ponds.length === this.laid?.ponds.length && landfills.length === this.laid.landfills.length && depots.length === this.laid.depots.length && docks.length === this.laid.docks.length && works.length === this.laid.works.length && roads.length === this.laid.roads?.length && sites.length === this.laid.sites.length && springs.length === this.laid.springs.length && overgrown(sites) === overgrown(this.laid.sites) && forests.every(({ seen }, i) => seen === this.laid?.forests?.[i]?.seen); // prettier-ignore
    if (same) return;
    // Before anybody drives there: whoever does goes by it.
    if (!this.laid && (streets.length || studs.length))
      atlas.people.host.setStreets(streets, this.day(atlas), studs.map(({ ids, line }) => ({ ids, line }))); // prettier-ignore
    this.laid = laid;
    this.all = undefined;
    this.employ(atlas);
    const rings = [...courses.map(({ outline }) => outline), ...[...ponds, ...tilled, ...sites, ...(open?.fields ?? []), ...forests].map(({ ring }) => ring), ...[...landfills, ...depots, ...stations].map(({ yard }) => yard), ...docks.map(({ row }) => [row.from, row.to]), ...works.map(({ things }) => things.map(({ at: [lng, lat] }): [number, number] => [lng, lat])), ...[...roads, ...streets, ...studs].map(({ line }) => line), ...lines.map(({ towers }) => towers), ...springs.map(({ lawn, paths }) => [lawn, ...paths].flat()), ...gardens.map(({ maze, paths, play }) => reachOf(maze, paths, play && [play[0], play[1]]))]; // prettier-ignore
    this.boxes = rings.map((ring) => {
      const [lngs, lats] = [ring.map(([lng]) => lng), ring.map(([, lat]) => lat)];
      return [Math.min(...lngs) - SOON, Math.min(...lats) - SOON, Math.max(...lngs) + SOON, Math.max(...lats) + SOON]; // prettier-ignore
    });
  }
}

const overgrown = (sites: readonly ClearedGround[]) =>
  sites.filter(({ regrown }) => regrown).length;

/** What there was of them by then; undefined is today. Since when a yard has had its machines, or a store its trucks, nobody says. */
export function thereBy(
  grounds: Laid,
  era?: number,
): Laid & {
  landfills: Landfill[];
  depots: Depot[];
  docks: LoadingYard[];
  works: Works[];
  roads: ClosedRoad[];
  sites: ClearedGround[];
  springs: Springs[];
  forests: YoungForest[];
} {
  const { ponds, landfills = [], depots = [], docks = [], works = [], roads = [], sites = [], springs = [], forests = [] } = grounds; // prettier-ignore
  const there = ({ from = -Infinity }: { from?: number }) => (era ?? Infinity) >= from;
  return {
    ...grounds,
    ponds: ponds.filter(there),
    landfills: landfills.filter(there),
    depots: era === undefined ? depots : [],
    docks: era === undefined ? docks : [],
    works: era === undefined ? works : [],
    roads: roads.filter(there),
    springs: springs.filter(there),
    sites: sites.filter(there).map((site) => clearedBy(site, era)),
    // As far as its trees had grown by then; as a dump it looks alike in every year.
    forests: forests.map((forest) => ({ ...forest, seen: Math.max(forest.dump - 1, Math.min(era ?? Infinity, forest.seen)) })), // prettier-ignore
  };
}
