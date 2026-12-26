import type { AtlasFeature } from '../03-normalize';
import { removeVoid, type Territory } from './territory';

/** From where it shows: no farther out than any camera goes. */
export const BEYOND_ZOOM = 12;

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
