import type { BBox, ClosedRoad, Grounds as Laid, Landfill } from '@atlas/shared';
import type * as GroundsModule from '../grounds';
import type { Grounds } from '../grounds';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';
import { daysOn } from './year';

/** How far out of view one of them may be when their part is fetched, degrees: about 300 m. */
const SOON = 0.003;
/** From farther up nothing of theirs can be told apart, but for what the tiles have of it. */
const FROM = 14.5;

/** The grounds that no map has (grounds/): golf courses, ponds, large fields and landfills, which only who comes near them needs. */
export class GroundsState {
  private module: typeof GroundsModule | undefined;
  private asked = false;
  /** What there is of them in the year on the map, and what that was made from. */
  private all: Grounds | undefined;
  private laid: Laid | undefined;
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
      this.employ(atlas);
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

  /** Nobody is out on them, whatever the year. */
  clear() {
    this.all?.clear();
  }

  /** Who works at a landfill comes through the city's traffic (life/landfill/). */
  private employ({ people, tileCache }: AtlasState) {
    if (tileCache.source.grounds?.landfills?.length)
      people.host.setLandfills(this.laid!.landfills ?? []);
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
    const { courses, ponds, tilled = [], landfills = [], roads = [], stations = [], lines = [], streets = [] } = laid; // prettier-ignore
    const same = ponds.length === this.laid?.ponds.length && landfills.length === this.laid.landfills?.length && roads.length === this.laid.roads?.length; // prettier-ignore
    if (same) return;
    // Before anybody drives there: whoever does goes by it.
    if (!this.laid && streets.length) atlas.people.host.setStreets(streets, this.day(atlas));
    this.laid = laid;
    this.all = undefined;
    if (this.asked) this.employ(atlas);
    const rings = [...courses.map(({ outline }) => outline), ...[...ponds, ...tilled].map(({ ring }) => ring), ...[...landfills, ...stations].map(({ yard }) => yard), ...[...roads, ...streets].map(({ line }) => line), ...lines.map(({ towers }) => towers)]; // prettier-ignore
    this.boxes = rings.map((ring) => {
      const [lngs, lats] = [ring.map(([lng]) => lng), ring.map(([, lat]) => lat)];
      return [Math.min(...lngs) - SOON, Math.min(...lats) - SOON, Math.max(...lngs) + SOON, Math.max(...lats) + SOON]; // prettier-ignore
    });
  }
}

/** What there was of them by then; undefined is today. */
export function thereBy(
  grounds: Laid,
  era = Infinity,
): Laid & { landfills: Landfill[]; roads: ClosedRoad[] } {
  const { ponds, landfills = [], roads = [] } = grounds;
  const there = ({ from = -Infinity }: { from?: number }) => era >= from;
  return {
    ...grounds,
    ponds: ponds.filter(there),
    landfills: landfills.filter(there),
    roads: roads.filter(there),
  };
}
