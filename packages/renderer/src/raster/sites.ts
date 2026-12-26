/**
 * What a city's pack says of the ground in its houses' archive (packages/data 18-houses.ts): where an
 * estate was built that the city's archive still has as fields, where trucks stand in a yard, and which
 * streets the grass has taken because no house was ever built along them. The rows of
 * houses in it are another subject's (rows.ts).
 */
import type { TileAddress } from '@atlas/shared';
import { valueNoise } from '../glyphs/select';
import { cutLine } from '../history/era';
import type { TileFeatureLike, TileLayerLike } from './geometry';
import { without, type Cleared } from './grounds';
import { EXTENT, insidePolygon, mercatorAt, metersPerUnit, type TilePoint } from './tile-space';

type Layers = Readonly<Record<string, TileLayerLike>>;

/** The layer in the archive: the map itself draws nothing of it. */
export const SITES = 'sites';
/**
 * A street that nobody drives on: how wide it still is between the grass, m, how much of it the grass
 * has closed over, how long about such a stretch is, m, and in what steps that is looked at, m.
 */
const WORN = { wide: 3.2, gone: 0.36, stretch: 24, step: 4, seed: 61 } as const;
/** What a field or a wood was before the houses, and what grows over the lots where none came. */
const FIELDS = ['tree', 'trees', 'farmland', 'grass'] as const,
  LOTS = ['farmland', 'grass'] as const;

type Overgrown = { ring: TilePoint[]; clear: readonly string[] };

/**
 * The streets of a layer that lie in overgrown ground, bare earth without traffic: with only a
 * track left, but for the clear ones. One that leads there is cut where that ground begins. */
function wornIn(
  layer: TileLayerLike,
  grounds: readonly Overgrown[],
  tile: TileAddress,
): TileLayerLike {
  const scale = EXTENT / layer.extent;
  // By its place on the globe, so that both tiles of a border tell the same.
  const bare = ({ x, y }: TilePoint) =>
    valueNoise(...mercatorAt(tile, { x: x * scale, y: y * scale }), WORN.stretch, WORN.seed) >
    WORN.gone;
  const step = WORN.step / metersPerUnit(tile) / scale;
  const within = ({ x, y }: TilePoint) =>
    grounds.some(({ ring }) => insidePolygon([ring], { x: x * scale, y: y * scale }));
  const clear = new Set(grounds.flatMap(({ clear }) => clear));
  let same = true;
  const features: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const { type, properties } = feature;
    const lines = type === 2 && String(properties.class).startsWith('road_') ? feature.loadGeometry() : []; // prettier-ignore
    const there = lines.flatMap((line) => cutLine(line, step, within));
    if (!there.length) {
      features.push(feature);
      continue;
    }
    same = false;
    const left = lines.flatMap((line) => cutLine(line, step, (at) => !within(at)));
    if (left.length) features.push({ type, properties, loadGeometry: () => left });
    const whole = clear.has(String(properties.id));
    const now = { ...properties, closed: true, made: 'earth', ...(!whole && { width: WORN.wide }) };
    const worn = whole ? there : there.flatMap((line) => cutLine(line, step, bare));
    features.push({ type, properties: now, loadGeometry: () => worn });
  }
  return same
    ? layer
    : { extent: layer.extent, length: features.length, feature: (i) => features[i]! };
}

/** The layers of a tile as the sites in it have them, and where their trucks stand (`LifeGeometry.trucks`). */
export function withSites(
  { [SITES]: sites, ...layers }: Layers,
  tile: TileAddress,
): { layers: Layers; trucks?: Float32Array } {
  if (!sites) return { layers };
  const scale = EXTENT / sites.extent;
  const built: TilePoint[][] = [],
    grounds: Overgrown[] = [],
    meadows: TileFeatureLike[] = [],
    trucks: number[] = [];
  for (let i = 0; i < sites.length; i++) {
    const feature = sites.feature(i);
    const { type, properties } = feature;
    // Another's (rows.ts).
    if (properties.class === 'row') continue;
    const rings = feature.loadGeometry().map((ring) => ring.map(({ x, y }) => ({ x: x * scale, y: y * scale }))); // prettier-ignore
    const [ring] = rings;
    if (!ring?.length) continue;
    if (properties.class === 'truck') {
      const turn = (Number(properties.bearing) * Math.PI) / 180;
      trucks.push(ring[0]!.x, ring[0]!.y, Math.sin(turn), -Math.cos(turn));
    } else if (type === 3 && properties.class === 'site') built.push(...rings);
    else if (type === 3) {
      const id = String(properties.id);
      grounds.push(...rings.map((ring) => ({ ring, clear: String(properties.clear).split(' ') })));
      // Tall grass that cattle graze: a field that nobody has mapped (fields/farms.ts).
      const meadow = { id, class: 'farmland', wild: true };
      meadows.push({ type, properties: meadow, loadGeometry: () => rings });
    }
  }
  const cleared: Cleared[] = [
    ...(built.length ? FIELDS.map((of) => ({ of, in: built })) : []),
    ...(grounds.length ? LOTS.map((of) => ({ of, in: grounds.map(({ ring }) => ring) })) : []),
  ];
  const now: Record<string, TileLayerLike> = {};
  if (meadows.length)
    now[SITES] = { extent: EXTENT, length: meadows.length, feature: (i) => meadows[i]! };
  for (const [name, layer] of Object.entries(layers)) {
    const left = cleared.length ? without(layer, cleared) : layer;
    now[name] = grounds.length ? wornIn(left, grounds, tile) : left;
  }
  return { layers: now, ...(trucks.length && { trucks: Float32Array.from(trucks) }) };
}
