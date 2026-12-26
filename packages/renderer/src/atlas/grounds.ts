import type { Grounds as Laid } from '@atlas/shared';
import type { Grounds } from '../grounds';
import type { LngLatBounds } from '../life/procession';
import type { AtlasState } from './state';
import { inPast } from './timeline';
import { viewBounds } from './view';

/** How far out of view one of them may be when their part is fetched, degrees: about 300 m. */
const SOON = 0.003;

/** The grounds that no map has (grounds/): golf courses, ponds, large fields, landfills and yards of road machines, which only who comes near them needs. */
export class GroundsState {
  private all: Grounds | undefined;
  private boxes: readonly LngLatBounds[] | undefined;
  private asked = false;

  /** What there is of them in the year that the map shows. */
  now(atlas: AtlasState): Grounds | undefined {
    if (inPast(atlas)) return undefined;
    const { grounds } = atlas.tileCache.source;
    if (!this.asked && grounds && atlas.modules.surfacesLoaded && this.near(grounds, atlas)) {
      this.asked = true;
      const { landfills, depots } = grounds;
      if (landfills?.length || depots?.length)
        atlas.people.host.setGrounds({
          ...(landfills && { landfills }),
          ...(depots && { depots }),
        });
      void import('../grounds').then(
        (of) => {
          this.all = new of.Grounds(atlas.sky, grounds);
          atlas.drawDirty = true;
        },
        // They stay as the tiles have them.
        () => {},
      );
    }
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

  private near(
    { courses, ponds, tilled = [], landfills = [], depots = [] }: Laid,
    atlas: AtlasState,
  ): boolean {
    this.boxes ??= [...courses.map(({ outline }) => outline), ...[...ponds, ...tilled].map(({ ring }) => ring), ...[...landfills, ...depots].map(({ yard }) => yard)].map((ring) => {
      const [lngs, lats] = [ring.map(([lng]) => lng), ring.map(([, lat]) => lat)];
      return [Math.min(...lngs) - SOON, Math.min(...lats) - SOON, Math.max(...lngs) + SOON, Math.max(...lats) + SOON]; // prettier-ignore
    }); // prettier-ignore
    const [west, south, east, north] = viewBounds(atlas);
    return this.boxes.some((box) => box[0] < east && box[2] > west && box[1] < north && box[3] > south); // prettier-ignore
  }
}
