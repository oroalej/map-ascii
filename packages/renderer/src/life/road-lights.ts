/** Who drives along the lights in a road (`RoadStuds`, grounds/studs/), for what they say of them in fog and rain (fog-moods.ts). */
import type { RoadStuds } from '@atlas/shared';
import { tileToLngLat } from '../raster/tile-space';
import { hashString } from './random';
import type { Mover, TileLife } from './simulate';

export type LitRoad = Pick<RoadStuds, 'ids' | 'line'>;

export class RoadLights {
  private readonly roads: readonly { ids: ReadonlySet<number>; box: readonly number[] }[];

  constructor(roads: readonly LitRoad[]) {
    this.roads = roads.map(({ ids, line }) => {
      const [lngs, lats] = [line.map(([lng]) => lng), line.map(([, lat]) => lat)];
      return {
        ids: new Set(ids.map(hashString)),
        box: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      };
    });
  }

  /** Whether they have some before them: the last piece of a road may have them only up to somewhere. */
  readonly along = ({ geo, tile }: Pick<TileLife, 'geo' | 'tile'>, m: Mover): boolean => {
    const id = geo.lineIds?.[m.line] ?? -1;
    const road = this.roads.find(({ ids }) => ids.has(id));
    if (!road) return false;
    const [lng, lat] = tileToLngLat(tile, m);
    const [west, south, east, north] = road.box as [number, number, number, number];
    // A lane is beside the line, a few meters.
    return lng >= west && lng <= east && lat > south - AROUND && lat < north + AROUND;
  };
}
/** Degrees. */
const AROUND = 1e-4;
