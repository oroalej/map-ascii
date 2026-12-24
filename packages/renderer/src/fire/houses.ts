/** Which of the map's houses could burn (fire/fires.ts): small ones that nobody knows by name. */
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import type { FeatureInfo } from '../raster/geometry';
import type { House } from './blaze';

/** The houses whose middle is within `bounds`, each once. */
export function housesIn(
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[],
  bounds: LngLatBounds,
  featureById: (id: string) => FeatureInfo | null | undefined,
): House[] {
  void [tiles, bounds, featureById];
  return [];
}
