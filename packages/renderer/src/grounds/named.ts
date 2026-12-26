/** What the legend lists of the grounds, while any of it is on screen (in-view.ts). */
import { isFarAt } from '../characters';
import type { LngLatBounds } from '../life/procession';
import type { LngLat, Troop, Wild, WildScene } from '../wildlife/scene';

type Name = 'landfill' | 'large-fields';
const NONE: Wild = {};

export class Named implements Troop {
  private readonly places: readonly { name: Name; box: LngLatBounds }[];

  constructor(rings: Readonly<Record<Name, readonly (readonly LngLat[])[]>>) {
    this.places = (Object.keys(rings) as Name[]).flatMap((name) =>
      rings[name].map((ring) => ({ name, box: boxOf(ring) })),
    );
  }

  update({ wide, bounds: [west, south, east, north] }: WildScene): Wild {
    // From afar their ground is not drawn (drawing.ts).
    if (!this.places.length || isFarAt(wide)) return NONE;
    const seen = this.places.flatMap(({ name, box }) =>
      box[0] < east && box[2] > west && box[1] < north && box[3] > south ? [name] : [],
    );
    return seen.length ? { seen: [...new Set(seen)] } : NONE;
  }
  clear() {}
}

const boxOf = (ring: readonly LngLat[]): LngLatBounds => {
  const [lngs, lats] = [ring.map(([lng]) => lng), ring.map(([, lat]) => lat)];
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
};
