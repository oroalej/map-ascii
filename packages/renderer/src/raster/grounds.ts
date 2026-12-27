/**
 * What no map has of a city's grounds (`<city>.grounds.json`, @atlas/shared grounds.ts), as features of
 * the tiles they lie in: the tile worker adds the golf course, the ponds, the hot springs, the ground cleared to build on, the roads that aren't open
 * yet, the concrete that trucks are unloaded on, the power station's yard, a garden's paths and the trees of a young forest beside those of the city's archive. It leaves out the fields that
 * were taken for the course's own grass, the trees that stood where there is a road, gravel or a maze now,
 * the grown wood where there is a young one, and the street that a new road took the place of; and a street that is rebuilt is as wide as it gets.
 * How the course is mown, the banks round the ponds and the station's steel are drawn over that
 * (grounds/).
 */
import {
  reachOf,
  type BBox,
  type ClearedGround,
  type Grounds,
  type TileAddress,
  type YoungForest,
} from '@atlas/shared';
import { gardenPlan, SAND } from '../grounds/garden/layout';
import { PLANTED, plantedTrees, type Planted } from '../grounds/forest/planted';
import { clipLine, clipRing } from '../history/era';
import type { TileFeatureLike, TileLayerLike } from './geometry';
import {
  EXTENT,
  insidePolygon,
  lngLatToTile,
  metersPerUnit,
  ringCentroid,
  signedArea,
  type TilePoint,
} from './tile-space';

/** The layer they are in, in a map tile. */
export const GROUNDS = 'grounds';
/** The kinds of their features, by which the map tells them from others of their class. */
export const GroundKind = {
  golf: 'leisure=golf_course',
  carts: 'golf=cartpath',
  pond: 'water=pond',
  /** Its rim is a wall and no bank: nothing grows by it, and no fish live in it. */
  pool: 'leisure=swimming_pool',
  cleared: 'landuse=construction',
  closed: 'highway=construction',
  power: 'power=substation',
  docks: 'service=loading',
  yard: 'amenity=bus_station',
  garden: 'highway=footway',
} as const;
/** How wide the carts' paths are, m, where the map only has a line. */
const CARTS = 2.4;
/** How wide the gates in a power station's fence are, m. */
const GATE = 7;
/** How far beside a road that is being built no tree is left, and so near to a transformer a house is that, m. */
const VERGE = 1.5,
  UNIT = 8;
/** What the archive has of a class goes where its middle is inside one of the rings, or so near to a line, tile units. */
export type Cleared = { of: 'building' | 'tree' | 'trees' | 'farmland' | 'grass' } & (
  { in: readonly (readonly TilePoint[])[] } | { along: readonly TilePoint[]; by: number }
);
/** From where a tree or a lamp is a feature of its own, as in the archive, and how far past a tile's edge a crown may be of it. */
const CLOSE = { from: 16, past: EXTENT / 16 } as const;

/** A coconut palm in a field, m: some are up to 6 m higher. */
const PALM = { variant: 'palm', height: 11, crown: 7 } as const;

/** At tiles smaller than this they are a character or two, and nothing waits for them. */
const SEEN = 12;

/** Whether anything in those boxes may reach into a tile, with the crowns of its trees. */
export function mayHold(boxes: readonly BBox[], tile: TileAddress): boolean {
  if (tile.z < SEEN) return false;
  return boxes.some(([west, south, east, north]) => {
    const [from, to] = [lngLatToTile(tile, west, north), lngLatToTile(tile, east, south)];
    return Math.max(from.x, from.y) < EXTENT + CLOSE.past && Math.min(to.x, to.y) > -CLOSE.past;
  });
}

/** Streets of the map by their ids: how wide each is now, m, or nothing if it is gone. */
type Changed = Map<string, number | undefined>;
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
  {
    courses,
    ponds,
    docks = [],
    works = [],
    open,
    roads = [],
    stations = [],
    sites = [],
    springs = [],
    streets: rebuilt = [],
    gardens = [],
    forests = [],
    yards = [],
  }: Grounds,
  tile: TileAddress,
  era: number | undefined,
) {
  const features: TileFeatureLike[] = [];
  const cleared: Cleared[] = [];
  /** The streets that others took the place of, and how wide those are now that are rebuilt, m. */
  const streets: Changed = new Map(rebuilt.map(({ id, wide }) => [id, wide]));
  const outlines: TilePoint[][] = [];
  /** The woods on the map that are young forests, or once were no wood at all. */
  const young = new Map<string, 'dump' | 'planted'>();
  const unit = 1 / metersPerUnit(tile);
  const put = (place: readonly [number, number]) => lngLatToTile(tile, ...place);
  const area = (ring: readonly (readonly [number, number])[], properties: TileFeatureLike['properties']) => {
    const cut = clipRing(ring.map((place) => put(place as [number, number])));
    if (cut.length <= 3) return false;
    features.push({ type: 3, properties, loadGeometry: () => [cut] });
    return true;
  }; // prettier-ignore
  const tree = (id: string, place: readonly [number, number], shape: { height: number; crown: number; variant?: string }) => {
    const at = put(place);
    if (Math.min(at.x, at.y) < -CLOSE.past || Math.max(at.x, at.y) > EXTENT + CLOSE.past) return;
    features.push({ type: 1, properties: { id: `grounds:${id}`, class: 'tree', kind: 'natural=tree', ...shape }, loadGeometry: () => [[at]] });
  }; // prettier-ignore
  for (const { id, outline, roofs, trees } of courses) {
    if (!area(outline, { id: `grounds:${id}`, class: 'grass', kind: GroundKind.golf })) continue;
    outlines.push(outline.map(put));
    roofs.forEach(
      ({ ring, high }, i) =>
      area(ring, { id: `grounds:${id}/roof-${i + 1}`, class: 'building', kind: 'building=civic', height: high }), // prettier-ignore
    );
    if (tile.z < CLOSE.from) continue;
    for (const [i, [lng, lat, height, crown]] of trees.entries())
      tree(`${id}/tree-${i + 1}`, [lng, lat], { height, crown });
  }
  // Nobody knows which palms stood in the fields of long ago.
  if (tile.z >= CLOSE.from && era === undefined)
    for (const [i, place] of (open?.fields ?? []).flatMap(({ palms = [] }) => palms).entries())
      tree(`open/palm-${i + 1}`, place, { ...PALM, height: PALM.height + ((i * 5) % 7) });
  for (const [i, { ring, from = -Infinity }] of ponds.entries())
    if (era === undefined || era >= from)
      area(ring, { id: `grounds:pond-${i + 1}`, class: 'water_area', kind: GroundKind.pond });
  for (const { id, lawn, decks, pools, lamps, trees, from = -Infinity } of springs) {
    if ((era !== undefined && era < from) || !area(lawn, { id: `grounds:${id}`, class: 'grass', kind: 'landuse=grass' })) continue; // prettier-ignore
    for (const [i, ring] of decks.entries())
      area(ring, { id: `grounds:${id}/deck-${i + 1}`, class: 'paving', kind: 'place=square' });
    for (const [i, { ring }] of pools.entries())
      area(ring, { id: `grounds:${id}/pool-${i + 1}`, class: 'water_area', kind: GroundKind.pool });
    if (tile.z < CLOSE.from) continue;
    for (const [i, [lng, lat, height, crown]] of trees.entries())
      tree(`${id}/tree-${i + 1}`, [lng, lat], { height, crown });
    for (const [i, place] of lamps.entries()) {
      const at = put(place);
      if (Math.min(at.x, at.y) < 0 || Math.max(at.x, at.y) > EXTENT) continue;
      features.push({ type: 1, properties: { id: `grounds:${id}/lamp-${i + 1}`, class: 'furniture', variant: 'lamp', lamp_style: 'lantern' }, loadGeometry: () => [[at]] }); // prettier-ignore
    }
  }
  // No tree and no grass of before is left where the ground was cleared (cell.ts: what is `wild` lies under it).
  for (const site of sites) {
    if (era !== undefined && era < (site.from ?? -Infinity)) continue;
    const { id, ring, regrown } = clearedBy(site, era);
    area(ring, { id: `grounds:${id}`, class: regrown ? 'grass' : 'paving', kind: GroundKind.cleared }); // prettier-ignore
    // The pictures that its trees were found on are older.
    if (!regrown) cleared.push({ of: 'tree', in: [ring.map(put)] });
  }
  for (const { id, name, line, wide, made, from = -Infinity, instead = [] } of roads) {
    if (era !== undefined && era < from) continue;
    for (const one of instead) streets.set(one, undefined);
    const pieces = clipLine(line.map(put));
    if (!pieces.length) continue;
    // Of the least class, however wide: the larger ones are lit and loud with traffic wherever they are.
    const along = line.map(put);
    cleared.push({ of: 'tree', along, by: (wide / 2 + VERGE) * unit });
    // The picture that shows the houses may be older than the road.
    cleared.push({ of: 'building', along, by: (wide / 2) * unit });
    features.push({
        type: 2,
        properties: {
          ...{ id: `grounds:${id}`, class: 'road_minor', kind: GroundKind.closed },
          ...{ width: wide, closed: true, made },
          ...(name && { name }),
        },
        loadGeometry: () => pieces,
      }); // prettier-ignore
  }
  // Since when a store has its yard, or a factory its fans, nobody says.
  if (era === undefined)
    for (const { id, bare, paved } of docks) {
      if (paved)
        area(paved, { id: `grounds:${id}`, class: 'paving', kind: GroundKind.docks, closed: true });
      const ring = (paved ?? bare ?? []).map(put);
      cleared.push({ of: 'tree', in: [ring] });
      // The trucks stand where the map may still have a shed.
      if (paved) cleared.push({ of: 'building', in: [ring] });
    }
  if (era === undefined)
    for (const { id, ring } of yards) {
      area(ring, {
        id: `grounds:${id}`,
        class: 'paving',
        kind: GroundKind.yard,
        variant: 'concrete',
        closed: true,
      });
      cleared.push({ of: 'tree', in: [ring.map(put)] });
    }
  if (era === undefined)
    for (const { id, bare, things } of works) {
      if (bare) cleared.push({ of: 'tree', in: [bare.map(put)] });
      if (tile.z < CLOSE.from) continue;
      for (const [i, { kind, at: [lng, lat, way] }] of things.entries()) {
        if (kind !== 'lamp') continue;
        const at = put([lng, lat]);
        if (Math.min(at.x, at.y) < 0 || Math.max(at.x, at.y) >= EXTENT) continue;
        features.push({
          type: 1,
          properties: { id: `grounds:${id}/lamp-${i + 1}`, class: 'furniture', kind: 'highway=street_lamp', variant: 'lamp', lamp_bearing: 90 + (way * 180) / Math.PI },
          loadGeometry: () => [[at]],
        });
      }
    } // prettier-ignore
  for (const { id, name, yard, gravel, gates, units } of stations) {
    const rings = gravel.filter((ring) => area(ring, { id: `grounds:${id}`, class: 'paving', kind: GroundKind.power, name, closed: true })).map((ring) => ring.map(put)); // prettier-ignore
    // From the air its machines were taken for houses, and its frames for trees.
    cleared.push({ of: 'tree', in: rings }, { of: 'building', in: rings });
    for (const [lng, lat] of units) {
      const at = put([lng, lat]);
      cleared.push({ of: 'building', along: [at, at], by: UNIT * unit });
    }
    if (tile.z < CLOSE.from) continue;
    const fence = fenced([...yard, yard[0]!].map(put), gates.map(put), (GATE / 2) * unit).flatMap(clipLine); // prettier-ignore
    if (fence.length)
      features.push({
        type: 2,
        properties: { id: `grounds:${id}/fence`, class: 'barrier', kind: 'barrier=fence' },
        loadGeometry: () => fence,
      });
  }
  for (const garden of gardens) {
    if (!mayHold([around(reachOf(garden.maze, garden.paths, garden.play && [garden.play[0], garden.play[1]]))], tile)) continue; // prettier-ignore
    const { id, paths, wide } = garden;
    // Nobody from town strolls there by night, so Life has no line of it: who visits is grounds/garden/.
    for (const [i, path] of paths.entries()) {
      const along = path.map(put);
      cleared.push({ of: 'tree', along, by: (wide / 2 + VERGE) * unit });
      const pieces = clipLine(along);
      if (pieces.length)
        features.push({
          type: 2,
          properties: { id: `grounds:${id}/path-${i + 1}`, class: 'path', kind: GroundKind.garden, width: wide, closed: true }, // prettier-ignore
          loadGeometry: () => pieces,
        });
    }
    if (tile.z < CLOSE.from) continue;
    const { corners, play } = gardenPlan(garden, { meters: ([lng, lat]) => pair(put([lng, lat]), 1 / unit) }); // prettier-ignore
    const back = ([x, y]: readonly [number, number]) => ({ x: x * unit, y: y * unit });
    cleared.push({ of: 'tree', in: [corners.map(back)] });
    if (play) cleared.push({ of: 'tree', along: [back(play.at), back(play.at)], by: SAND * unit });
  }
  for (const forest of forests) {
    if (!mayHold([around(forest.ring)], tile)) continue;
    const year = Math.min(era ?? Infinity, forest.seen);
    young.set(forest.of, year < forest.dump ? 'dump' : 'planted');
    if (tile.z >= CLOSE.from)
      for (const { row, place, at, high, crown } of treesOf(forest, year))
        tree(`${forest.id}/tree-${row}-${place}`, at, { height: high, crown }); // prettier-ignore
  }
  return { features, outlines, cleared: cleared.filter(reaches), streets, young };
}

/** Whether anything of a tile may be cleared there. */
function reaches(one: Cleared) {
  const places = 'in' in one ? one.in.flat() : one.along,
    past = CLOSE.past + ('in' in one ? 0 : one.by);
  const [xs, ys] = [places.map(({ x }) => x), places.map(({ y }) => y)];
  return Math.max(...xs) > -past && Math.min(...xs) < EXTENT + past && Math.max(...ys) > -past && Math.min(...ys) < EXTENT + past; // prettier-ignore
}

const pair = ({ x, y }: TilePoint, times: number): [number, number] => [x * times, y * times];
function around(places: readonly (readonly [number, number])[]): BBox {
  const [lngs, lats] = [places.map(([lng]) => lng), places.map(([, lat]) => lat)];
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}
/** A forest's trees in the year that was last asked for: every tile it lies in needs them. */
const known = new WeakMap<YoungForest, { year: number; trees: Planted[] }>();
function treesOf(forest: YoungForest, year: number): Planted[] {
  let held = known.get(forest);
  if (held?.year !== year)
    known.set(
      forest,
      (held = {
        year,
        trees: plantedTrees(forest, year).filter(({ crown }) => crown > PLANTED.sapling),
      }),
    );
  return held.trees;
}

/** A layer with grass under a young forest instead of the wood that it has there; itself if it has none of them. */
function thinned(
  layer: TileLayerLike,
  young: ReadonlyMap<string, 'dump' | 'planted'>,
): TileLayerLike {
  if (!young.size) return layer;
  let same = true;
  const kept: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const now = young.get(String(feature.properties.id));
    same &&= !now;
    // A dump is bare ground, which the map has where it has nothing.
    if (now === 'dump') continue;
    const rings = now && feature.loadGeometry();
    kept.push(rings ? { type: feature.type, properties: { ...feature.properties, class: 'grass' }, loadGeometry: () => rings } : feature); // prettier-ignore
  }
  return same ? layer : { extent: layer.extent, length: kept.length, feature: (i) => kept[i]! };
}

/** A line without what is nearer to a gate than so much. */
export function fenced(line: readonly TilePoint[], gates: readonly TilePoint[], half: number) {
  const out: TilePoint[][] = [];
  let piece: TilePoint[] = [line[0]!];
  const close = () => {
    if (piece.length > 1) out.push(piece);
    piece = [];
  };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = Math.hypot(dx, dy);
    if (!long) continue;
    const at = (d: number) => ({ x: a.x + (dx * d) / long, y: a.y + (dy * d) / long });
    // Those in this stretch of it, one after the other.
    const cuts = gates
      .map(({ x, y }) => ({
        along: ((x - a.x) * dx + (y - a.y) * dy) / long,
        off: Math.abs((x - a.x) * dy - (y - a.y) * dx) / long,
      }))
      .filter(({ along, off }) => off < half && along > 0 && along < long)
      .sort((one, other) => one.along - other.along);
    for (const { along } of cuts) {
      piece.push(at(Math.max(0, along - half)));
      close();
      piece = [at(Math.min(long, along + half))];
    }
    piece.push(b);
  }
  close();
  return out;
}

function isCleared(one: Cleared, at: TilePoint): boolean {
  if ('in' in one) return one.in.some((ring) => insidePolygon([[...ring]], at));
  const { along, by } = one;
  return along.some((to, i) => i > 0 && offLine(at, along[i - 1]!, to) < by);
}
function offLine({ x, y }: TilePoint, a: TilePoint, b: TilePoint): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

/**
 * A layer without what was `cleared`; itself if it has none of that. Woods and grass come many patches
 * to a feature: each goes or stays by itself, with the holes in it.
 */
export function without(layer: TileLayerLike, cleared: readonly Cleared[]): TileLayerLike {
  const scale = EXTENT / layer.extent;
  let same = true;
  const kept: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const { type, properties } = feature;
    const asked = cleared.filter(({ of }) => of === properties.class);
    const rings = asked.length ? feature.loadGeometry() : [];
    let gone = false;
    const left = rings.filter((ring) => {
      if (!ring.length) return true;
      // A hole is wound the other way, and follows its patch.
      if (type === 3 && signedArea(ring) * signedArea(rings[0]!) < 0) return !gone;
      const { x, y } = type === 3 ? ringCentroid(ring.slice(0, -1)) : ring[0]!;
      const at = { x: x * scale, y: y * scale };
      return !(gone = asked.some((one) => isCleared(one, at)));
    });
    if (left.length === rings.length) kept.push(feature);
    else {
      same = false;
      if (left.length) kept.push({ type, properties, loadGeometry: () => left });
    }
  }
  return same ? layer : { extent: layer.extent, length: kept.length, feature: (i) => kept[i]! };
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

/** A layer whose streets are as they are now; itself if it has none of those. */
function repaved(layer: TileLayerLike, streets: Changed): TileLayerLike {
  let same = true;
  const kept: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const id = String(feature.properties.id);
    if (feature.type !== 2 || !streets.has(id)) {
      kept.push(feature);
      continue;
    }
    same = false;
    const width = streets.get(id);
    if (width === undefined) continue;
    const lines = feature.loadGeometry();
    kept.push({
      type: 2,
      properties: { ...feature.properties, width, parking: false },
      loadGeometry: () => lines,
    });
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
  const { features, outlines, cleared, streets, young } = groundsIn(grounds, tile, era);
  const found = Object.entries(layers).map(([name, layer]) => [name, without(thinned(onCourses(repaved(layer, streets), outlines), young), cleared)] as const); // prettier-ignore
  const now = found.some(([name, layer]) => layer !== layers[name]) ? Object.fromEntries(found) : layers; // prettier-ignore
  // Under all that is mapped there, as the carts' paths are.
  return features.length ? { [GROUNDS]: layerOf(features), ...now } : now;
}
