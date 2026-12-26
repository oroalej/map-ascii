/**
 * An archive that adds to the city's (`<city>.beyond.pmtiles`, DATA.md): the same layers and zooms, with
 * what the city's own tiles leave out. What it calls `whole` takes the place of the piece of it that they
 * have, so a street or a house that they cut off goes on without a seam.
 */
import { isCovered, type OverlayCover, type TileAddress } from '@atlas/shared';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { archiveSource } from '../range-cache';
import type { TileFeatureLike, TileLayerLike } from './geometry';
import { patiently } from './patient';

export type Layers = Readonly<Record<string, TileLayerLike>>;
/** An overlay that failed or was too late: the tile goes without it for now. */
export const MISSED = 'missed' as const;
export type Overlay = (tile: TileAddress) => Promise<Layers | typeof MISSED | undefined>;

/** Nothing is asked for outside of `cover` or from further out than it begins. */
export function createOverlay(url: string, cover: OverlayCover): Overlay {
  let archive: PMTiles | undefined;
  const look = patiently<TileAddress, Layers, typeof MISSED>(
    async ({ z, x, y }: TileAddress): Promise<Layers | undefined> => {
      const asked = (archive ??= new PMTiles(archiveSource(url)));
      const response = await asked.getZxy(z, x, y).catch((error: unknown) => {
        // An archive keeps to its first answer, so the next tile asks a new one.
        if (archive === asked) archive = undefined;
        throw error;
      });
      return response && new VectorTile(new PbfReader(new Uint8Array(response.data))).layers;
    },
    MISSED,
  );
  return (tile) => (isCovered(cover, tile) ? look(tile) : Promise.resolve(undefined));
}

/** A tile's layers with an overlay's laid beside them. */
export function overlaid(layers: Layers, more: Layers): Layers {
  // Read once: a layer decodes a feature anew each time.
  const added = Object.entries(more).map(
    ([name, layer]) => [name, layer, featuresOf(layer)] as const,
  );
  const whole = new Set<unknown>();
  for (const [, , features] of added)
    for (const { properties } of features)
      if (properties.whole) {
        whole.add(properties.id);
        // A traced roof often stands for several footprints (packages/data/scripts/lib/traced-roofs.ts).
        if (typeof properties.replaces === 'string')
          for (const id of properties.replaces.split(' ')) whole.add(id);
      }
  const out: Record<string, TileLayerLike> = { ...layers };
  if (whole.size)
    for (const [name, layer] of Object.entries(layers))
      out[name] = layerOf(
        layer.extent,
        featuresOf(layer).filter(({ properties }) => !whole.has(properties.id)),
      );
  for (const [name, { extent }, features] of added) {
    const there = out[name];
    // One tile format goes for both; anything else would shift all that is added.
    if (there && there.extent !== extent) throw new Error(`An overlay's ${name} of another extent`);
    out[name] = layerOf(extent, there ? [...featuresOf(there), ...features] : features);
  }
  return out;
}

const featuresOf = (layer: TileLayerLike) =>
  Array.from({ length: layer.length }, (_, i) => layer.feature(i));
const layerOf = (extent: number, features: readonly TileFeatureLike[]): TileLayerLike => ({
  extent,
  length: features.length,
  feature: (i) => features[i]!,
});
