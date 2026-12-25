/**
 * The single trees of the tiles as those that do something with them need them: where each stands, how
 * wide its crown is and which of the city's kinds it is (species.ts).
 */
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { mappedKind, TREE_STRIDE } from '../raster/tree-records';
import { treeLook, treeNow, type CityTrees, type TreeTile } from '../species';
import type { KindNow, YearNow } from '../life/year';
import type { LngLatBounds } from '../life/procession';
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

/** What the map or the tile worker calls bamboo; the old giants come after it (classes.ts `TREE_KINDS`). */
const MAPPED_BAMBOO = 4;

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
        if (mappedKind(records[i + 5]!) > MAPPED_BAMBOO)
          giants.push(crownOf(one, records, i, city));
      }
      known.set(records, (found = { city, giants }));
    }
    return found.giants;
  });
}

/**
 * The crowns in the view, or no more than `beyond` m outside it, that are fit for something today. A
 * tree in a tile's margin is left to the tile that it stands in.
 */
export function crownsIn(
  tiles: readonly TreeTile[],
  [west, south, east, north]: LngLatBounds,
  city: CityTrees,
  year: YearNow,
  beyond: number,
  fit: (crown: Crown, now: KindNow) => boolean,
): Crown[] {
  const found: Crown[] = [];
  for (const one of tiles) {
    const records = one.mesh.trees?.records;
    if (!records) continue;
    const { tile } = one;
    const past = beyond / metersPerUnit(tile);
    const [from, to] = [lngLatToTile(tile, west, north), lngLatToTile(tile, east, south)];
    const [left, right] = [Math.max(0, from.x - past), Math.min(EXTENT, to.x + past)];
    const [top, bottom] = [Math.max(0, from.y - past), Math.min(EXTENT, to.y + past)];
    if (left >= right || top >= bottom) continue;
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      const [x, y] = [records[i]!, records[i + 1]!];
      if (x < left || x >= right || y < top || y >= bottom) continue;
      const crown = crownOf(one, records, i, city);
      if (fit(crown, treeNow(year, crown.kind, crown.seed))) found.push(crown);
    }
  }
  return found;
}
