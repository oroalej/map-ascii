/** The footprints of the buildings on a city's published map, for `pnpm data:first-seen`. */
import type { LngLat } from '@atlas/shared';
import { openOverlayArchive, overlayArchiveTiles } from './overlay-tiles';

/** A building's outline, in as many polygons as the tiles cut it into (they overlap a little). */
export type Footprint = { id: string; polygons: LngLat[][][] };

/** What a tile says about a feature in the `buildings` layer. */
type Properties = Record<string, unknown>;

/**
 * Whether a feature is a building that can go up: not a part of one or its furniture (those come
 * and go with their building), not the grounds of a school or church (no height), and not one the
 * map already dates.
 */
export const isStandaloneBuilding = (p: Properties): boolean =>
  typeof p.class === 'string' &&
  p.class.startsWith('building') &&
  p.class !== 'building_part' &&
  p.class !== 'building_woodwork' &&
  typeof p.height === 'number' &&
  p.detail_parent === undefined &&
  p.start_year === undefined;

/** Every standalone building in a tile archive, in id order. */
export async function readFootprints(path: string): Promise<Footprint[]> {
  const { archive, close } = await openOverlayArchive(path);
  const found = new Map<string, Footprint>();
  try {
    for await (const { tile, parsed } of overlayArchiveTiles(archive)) {
      const layer = parsed.layers.buildings;
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (!isStandaloneBuilding(feature.properties)) continue;
        const { geometry } = feature.toGeoJSON(tile.x, tile.y, tile.z);
        const polygons =
          geometry.type === 'Polygon'
            ? [geometry.coordinates]
            : geometry.type === 'MultiPolygon'
              ? geometry.coordinates
              : [];
        const id = String(feature.properties.id);
        const footprint = found.get(id) ?? { id, polygons: [] };
        footprint.polygons.push(...(polygons as LngLat[][][]));
        found.set(id, footprint);
      }
    }
  } finally {
    await close();
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
