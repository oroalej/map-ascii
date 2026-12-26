/**
 * The golf course, the ponds and the ground cleared to build on that no map has (`<city>.grounds.json`, @atlas/shared grounds.ts), as
 * features of the tiles they lie in: the tile worker adds them beside those of the city's archive, and
 * leaves out the fields that were taken for the course's own grass. How the course is mown, and the
 * banks round the ponds, are drawn over that (grounds/).
 */
import type { BBox, ClearedGround, Grounds, TileAddress } from '@atlas/shared';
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
  cleared: 'landuse=construction',
} as const;
/** How wide the carts' paths are, m, where the map only has a line. */
const CARTS = 2.4;
/** From where a tree is a feature of its own, as in the archive, and how far past a tile's edge a crown may be of it. */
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

/** Ground that was cleared as it was by then: all bare until grass came back. */
export const clearedBy = ({ regrown, ...site }: ClearedGround, era = Infinity): ClearedGround =>
  regrown && era >= regrown.from ? { ...site, regrown } : site;

type Layers = Readonly<Record<string, TileLayerLike>>;

const layerOf = (features: readonly TileFeatureLike[]): TileLayerLike => ({
  extent: EXTENT,
  length: features.length,
  feature: (i) => features[i]!,
});

/** The features of a tile of the year `era`, or of today, and the outlines of the courses there. */
function groundsIn(
  { courses, ponds, sites = [] }: Grounds,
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
  for (const { id, outline, roofs, trees } of courses) {
    if (!area(outline, { id: `grounds:${id}`, class: 'grass', kind: GroundKind.golf })) continue;
    outlines.push(outline.map(put));
    roofs.forEach(
      ({ ring, high }, i) =>
      area(ring, { id: `grounds:${id}/roof-${i + 1}`, class: 'building', kind: 'building=civic', height: high }), // prettier-ignore
    );
    if (tile.z < TREES.from) continue;
    for (const [i, [lng, lat, height, crown]] of trees.entries()) {
      const at = put([lng, lat]);
      if (Math.min(at.x, at.y) < -TREES.past || Math.max(at.x, at.y) > EXTENT + TREES.past)
        continue;
      features.push({ type: 1, properties: { id: `grounds:${id}/tree-${i + 1}`, class: 'tree', kind: 'natural=tree', height, crown }, loadGeometry: () => [[at]] }); // prettier-ignore
    }
  }
  for (const [i, { ring, from = -Infinity }] of ponds.entries())
    if (era === undefined || era >= from)
      area(ring, { id: `grounds:pond-${i + 1}`, class: 'water_area', kind: GroundKind.pond });
  // No tree and no grass of before is left where the ground was cleared (cell.ts: what is `wild` lies under it).
  for (const site of sites) {
    if (era !== undefined && era < (site.from ?? -Infinity)) continue;
    const { id, ring, regrown } = clearedBy(site, era);
    area(ring, { id: `grounds:${id}`, class: regrown ? 'grass' : 'paving', kind: GroundKind.cleared }); // prettier-ignore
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
