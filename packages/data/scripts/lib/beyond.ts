import type { BBox } from '@atlas/shared';
import turfBbox from '@turf/bbox';
import type { AtlasFeature } from '../03-normalize';
import { OPEN_ID_PREFIX } from './open-buildings';
import { SEEN_ID_PREFIX } from './seen-houses';
import { inTerritory, removeVoid, type Territory } from './territory';

/** From where it shows: the map's tiles are of no lower zoom, as the camera goes no farther out. */
export const BEYOND_ZOOM = 15;

const FOUND = [OPEN_ID_PREFIX, SEEN_ID_PREFIX];

/** The city's features, and apart from them the houses of no map (`open:`, `seen:`) whose middle lies past its line. */
export function splitHouses(
  features: readonly AtlasFeature[],
  territory: Territory,
): [city: AtlasFeature[], past: AtlasFeature[]] {
  const city: AtlasFeature[] = [],
    past: AtlasFeature[] = [];
  for (const feature of features) {
    const [west, south, east, north] = turfBbox(feature) as BBox;
    const out =
      FOUND.some((prefix) => String(feature.properties.id).startsWith(prefix)) &&
      !inTerritory((west + east) / 2, (south + north) / 2, territory);
    (out ? past : city).push(feature);
  }
  return [city, past];
}

/**
 * What the city's own tiles leave out, because it lies past the city's line but still where the camera
 * goes. Whatever the line cuts is in here whole, marked `whole`: it takes the place of the piece that
 * the city's tiles have of it.
 */
export function beyondFeatures(
  features: readonly AtlasFeature[],
  territory: Territory,
): AtlasFeature[] {
  return features.flatMap((feature) => {
    if (feature.tippecanoe.maxzoom < BEYOND_ZOOM) return [];
    const kept = removeVoid(feature, territory);
    if (kept === feature) return [];
    return [
      {
        ...feature,
        properties: { ...feature.properties, ...(kept && { whole: true }) },
        tippecanoe: {
          ...feature.tippecanoe,
          minzoom: Math.max(BEYOND_ZOOM, feature.tippecanoe.minzoom),
        },
      },
    ];
  });
}
