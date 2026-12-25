/**
 * The single trees of the tiles as those that do something with them need them: where each stands, how
 * wide its crown is and which of the city's kinds it is (species.ts).
 */
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import { OLD, treeLook, treeNow, type CityTrees, type TreeTile } from '../species';
import type { KindNow, YearNow } from '../life/year';
import type { LngLatBounds } from '../life/procession';
import { inside } from './plane';
import type { LngLat } from './scene';

export type Crown = {
  at: LngLat;
  /** From its trunk to its rim, m; its height, m. */
  radius: number;
  high: number;
  seed: number;
  look: number;
  /** Its place among `CityTrees.kinds`, or -1. */
  kind: number;
};

function crownOf({ tile }: TreeTile, records: Float32Array, i: number, city: CityTrees): Crown {
  const seed = records[i + 4]!;
  return {
    at: tileToLngLat(tile, { x: records[i]!, y: records[i + 1]! }),
    radius: records[i + 2]! * metersPerUnit(tile),
    high: records[i + 3]!,
    seed,
    ...treeLook(city, seed, records[i + 5]!),
  };
}

type Known = { city: CityTrees; giants: readonly Crown[] };
const known = new WeakMap<Float32Array, Known>();
/** The old giants of the tiles. */
export function giantsOf(tiles: readonly TreeTile[], city: CityTrees): Crown[] {
  return tiles.flatMap((one) => {
    const records = one.mesh.trees?.records;
    if (!records) return [];
    let found = known.get(records);
    if (found?.city !== city) {
      const giants: Crown[] = [];
      for (let i = 0; i < records.length; i += TREE_STRIDE) {
        const crown = crownOf(one, records, i, city);
        if (crown.look >= OLD) giants.push(crown);
      }
      known.set(records, (found = { city, giants }));
    }
    return found.giants;
  });
}

/** The crowns in the view, or no more than `beyond` m outside it, that are fit for something today. */
export function crownsIn(
  tiles: readonly TreeTile[],
  bounds: LngLatBounds,
  city: CityTrees,
  year: YearNow,
  beyond: number,
  fit: (crown: Crown, now: KindNow) => boolean,
): Crown[] {
  const found: Crown[] = [];
  for (const one of tiles) {
    const records = one.mesh.trees?.records;
    if (!records) continue;
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      const crown = crownOf(one, records, i, city);
      if (inside(bounds, crown.at, beyond) && fit(crown, treeNow(year, crown.kind, crown.seed)))
        found.push(crown);
    }
  }
  return found;
}
