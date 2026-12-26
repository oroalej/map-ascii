/**
 * The golf course, the ponds and the hot springs that no map has (`<city>.grounds.json`, @atlas/shared grounds.ts), as
 * features of the tiles they lie in: the tile worker adds them beside those of the city's archive, and
 * leaves out the fields that were taken for the course's own grass. How the course is mown, and the
 * banks round the ponds, are drawn over that (grounds/).
 */
import type { BBox, Grounds, TileAddress } from '@atlas/shared';
import { clipRing } from '../history/era';
import type { TileFeatureLike, TileLayerLike } from './geometry';
import { EXTENT, insidePolygon, lngLatToTile, ringCentroid, type TilePoint } from './tile-space';

/** The layer they are in, in a map tile. */
export const GROUNDS = 'grounds';
/** The kinds of their features, by which the map tells them from others of their class. */
export const GroundKind = {
  golf: 'leisure=golf_course',
  carts: 'golf=cartpath',
  pond: 'water=pond',
  /** Its rim is a wall and no bank: nothing grows by it, and no fish live in it. */
  pool: 'leisure=swimming_pool',
} as const;
/** How wide the carts' paths are, m, where the map only has a line. */
const CARTS = 2.4;
/** From where a tree or a lamp is a feature of its own, as in the archive, and how far past a tile's edge a crown may be of it. */
const TREES = { from: 16, past: EXTENT / 16 } as const;

/** At tiles smaller than this they are a character or two, and nothing waits for them. */
const SEEN = 12;

/** Whether anything in those boxes may reach into a tile, with the crowns of its trees. */
export function mayHold(boxes: readonly BBox[], tile: TileAddress): boolean {
  if (tile.z < SEEN) return false;
  return boxes.some(([west, south, east, north]) => {
    const [from, to] = [lngLatToTile(tile, west, north), lngLatToTile(tile, east, south)];
    return Math.max(from.x, from.y) < EXTENT + TREES.past && Math.min(to.x, to.y) > -TREES.past;
  });
}

type Layers = Readonly<Record<string, TileLayerLike>>;

const layerOf = (features: readonly TileFeatureLike[]): TileLayerLike => ({
  extent: EXTENT,
  length: features.length,
  feature: (i) => features[i]!,
});

/** The features of a tile of the year `era`, or of today, and the outlines of the courses there. */
function groundsIn(
  { courses, ponds, springs = [] }: Grounds,
  tile: TileAddress,
  era: number | undefined,
) {
  const features: TileFeatureLike[] = [];
  const outlines: TilePoint[][] = [];
  const put = (place: readonly [number, number]) => lngLatToTile(tile, ...place);
  const area = (ring: readonly (readonly [number, number])[], properties: TileFeatureLike['properties']) => {
    const cut = clipRing(ring.map((place) => put(place as [number, number])));
    if (cut.length <= 3) return false;
    features.push({ type: 3, properties, loadGeometry: () => [cut] });
    return true;
  }; // prettier-ignore
  const point = (place: readonly [number, number], past: number, properties: TileFeatureLike['properties']) => {
    const at = put(place);
    if (Math.min(at.x, at.y) >= -past && Math.max(at.x, at.y) <= EXTENT + past)
      features.push({ type: 1, properties, loadGeometry: () => [[at]] });
  }; // prettier-ignore
  const plant = (id: string, trees: Grounds['courses'][number]['trees']) => {
    if (tile.z < TREES.from) return;
    for (const [i, [lng, lat, height, crown]] of trees.entries())
      point([lng, lat], TREES.past, { id: `grounds:${id}/tree-${i + 1}`, class: 'tree', kind: 'natural=tree', height, crown }); // prettier-ignore
  };
  for (const { id, outline, roofs, trees } of courses) {
    if (!area(outline, { id: `grounds:${id}`, class: 'grass', kind: GroundKind.golf })) continue;
    outlines.push(outline.map(put));
    roofs.forEach(
      ({ ring, high }, i) =>
      area(ring, { id: `grounds:${id}/roof-${i + 1}`, class: 'building', kind: 'building=civic', height: high }), // prettier-ignore
    );
    plant(id, trees);
  }
  for (const [i, { ring, from = -Infinity }] of ponds.entries())
    if (era === undefined || era >= from)
      area(ring, { id: `grounds:pond-${i + 1}`, class: 'water_area', kind: GroundKind.pond });
  for (const { id, lawn, decks, pools, lamps, trees, from = -Infinity } of springs) {
    if ((era !== undefined && era < from) || !area(lawn, { id: `grounds:${id}`, class: 'grass', kind: 'landuse=grass' })) continue; // prettier-ignore
    for (const [i, ring] of decks.entries())
      area(ring, { id: `grounds:${id}/deck-${i + 1}`, class: 'paving', kind: 'place=square' });
    for (const [i, { ring }] of pools.entries())
      area(ring, { id: `grounds:${id}/pool-${i + 1}`, class: 'water_area', kind: GroundKind.pool });
    plant(id, trees);
    if (tile.z < TREES.from) continue;
    for (const [i, place] of lamps.entries())
      point(place, 0, { id: `grounds:${id}/lamp-${i + 1}`, class: 'furniture', variant: 'lamp', lamp_style: 'lantern' }); // prettier-ignore
  }
  return { features, outlines };
}

/**
 * A layer as it is on a golf course: without the farmland whose middle is there, and with its paths
 * as those of the carts, which nobody from town walks along; itself if it has nothing there.
 */
function onCourses(layer: TileLayerLike, outlines: readonly TilePoint[][]): TileLayerLike {
  const scale = EXTENT / layer.extent;
  const within = (place: TilePoint | undefined) => {
    const at = place && { x: place.x * scale, y: place.y * scale };
    return !!at && outlines.some((outline) => insidePolygon([outline], at));
  };
  let same = true;
  const kept: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    let feature: TileFeatureLike | undefined = layer.feature(i);
    const { type, properties } = feature;
    const field = type === 3 && properties.class === 'farmland';
    if (field || (type === 2 && properties.class === 'path')) {
      const rings = feature.loadGeometry();
      const line = rings[0] ?? [];
      if (field && line.length && within(ringCentroid(line.slice(0, -1)))) feature = undefined;
      else if (!field && within(line[line.length >> 1])) {
        const { width = CARTS } = properties;
        const cart = { ...properties, kind: GroundKind.carts, width };
        feature = { type, properties: cart, loadGeometry: () => rings };
      }
      same &&= feature?.properties === properties;
    }
    if (feature) kept.push(feature);
  }
  return same ? layer : { extent: layer.extent, length: kept.length, feature: (i) => kept[i]! };
}

/** The layers of a tile with the grounds that lie in it; the same ones if none do. */
export function withGrounds(
  layers: Layers,
  grounds: Grounds,
  tile: TileAddress,
  era?: number,
): Layers {
  const { features, outlines } = groundsIn(grounds, tile, era);
  if (!features.length) return layers;
  const now = outlines.length
    ? Object.fromEntries(Object.entries(layers).map(([name, layer]) => [name, onCourses(layer, outlines)])) // prettier-ignore
    : layers;
  // Under all that is mapped there, as the carts' paths are.
  return { [GROUNDS]: layerOf(features), ...now };
}
