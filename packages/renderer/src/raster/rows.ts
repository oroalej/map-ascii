/**
 * Rows of houses that a city's map has as one long building each (`row_houses` in its pack): parted
 * into their houses, which are buildings like any other from then on (@atlas/shared row-houses.ts).
 */
import { ROOF_COLORS, rowHouses, unpackRing, type TileAddress } from '@atlas/shared';
import { clipRing } from '../history/era';
import type { TileFeatureLike, TileLayerLike } from './geometry';
import { EXTENT, lngLatToTile, signedArea, type TilePoint } from './tile-space';

type Layers = Readonly<Record<string, TileLayerLike>>;
type Properties = TileFeatureLike['properties'];
/** By the row's id: its houses, each with its number, of which those outside the tile are left out. */
type Rows = ReadonlyMap<string, readonly { nth: number; ring: TilePoint[]; roof?: string }[]>;

/** A layer with the houses of each row in place of the one long building. */
function parted(layer: TileLayerLike, rows: Rows): TileLayerLike {
  let same = true;
  const features: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const { type, properties } = feature;
    const houses = type === 3 ? rows.get(String(properties.id)) : undefined;
    if (!houses) {
      features.push(feature);
      continue;
    }
    same = false;
    const { roof_plan: _, ...row } = properties;
    const scale = layer.extent / EXTENT;
    for (const { nth, ring, roof } of houses)
      features.push({
        type,
        // A row has stood for years: its roofs are patched, and some houses built on.
        properties: { ...row, id: `${String(row.id)}/${nth}`, ...(roof && { roof, worn: true }) },
        loadGeometry: () => [ring.map(({ x, y }) => ({ x: x * scale, y: y * scale }))],
      });
  }
  return same
    ? layer
    : { extent: layer.extent, length: features.length, feature: (i) => features[i]! };
}

/** The houses of a row that lie in a tile, wound as the outlines in tiles are. */
function rowIn({ ring: packed, long, roofs = '' }: Properties, tile: TileAddress) {
  return rowHouses(unpackRing(String(packed)), Number(long)).flatMap((house, nth) => {
    const ring = clipRing(house.slice(1).map(([lng, lat]) => lngLatToTile(tile, lng, lat)));
    if (ring.length < 4) return [];
    const roof = ROOF_COLORS[Number(String(roofs)[nth])];
    return [{ nth, ring: signedArea(ring) < 0 ? ring.reverse() : ring, ...(roof && { roof }) }];
  });
}

/**
 * The layers of a tile with the rows parted that `sites`, the layer of that name in the houses' archive,
 * tells of. The same ones in any year, before those that the map knows too: there they stand in for the
 * houses of old.
 */
export function withRows(
  layers: Layers,
  sites: TileLayerLike | undefined,
  tile: TileAddress,
): Layers {
  const rows = new Map<string, ReturnType<typeof rowIn>>();
  for (let i = 0; i < (sites?.length ?? 0); i++) {
    const { properties } = sites!.feature(i);
    if (properties.class === 'row') rows.set(String(properties.id), rowIn(properties, tile));
  }
  if (!rows.size) return layers;
  return Object.fromEntries(
    Object.entries(layers).map(([name, layer]) => [name, parted(layer, rows)]),
  );
}
