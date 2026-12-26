/**
 * What a city's pack says of the ground in its houses' archive (packages/data 18-houses.ts): where an
 * estate was built that the city's archive still has as fields, where trucks stand in a yard, and which
 * streets the grass has taken because no house was ever built along them.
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

type Overgrown = { id: string; ring: readonly TilePoint[]; clear: ReadonlySet<string> };

/** Halfway along a line. */
function middleOf(line: readonly TilePoint[]): TilePoint {
  const lengths = line.slice(1).map((b, i) => Math.hypot(b.x - line[i]!.x, b.y - line[i]!.y));
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (left <= length && length > 0) {
      const [a, b, t] = [line[i]!, line[i + 1]!, left / length];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= length;
  }
  return line[0]!;
}

/** The streets of a layer that lie in overgrown ground, bare earth without traffic: with only a track left, but for the clear ones. */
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
  let same = true;
  const features = Array.from({ length: layer.length }, (_, i): TileFeatureLike => {
    const feature = layer.feature(i);
    const { type, properties } = feature;
    if (type !== 2 || !String(properties.class).startsWith('road_')) return feature;
    const rings = feature.loadGeometry();
    if (!rings[0]?.length) return feature;
    const { x, y } = middleOf(rings[0]);
    const ground = grounds.find(({ ring }) => insidePolygon([[...ring]], { x: x * scale, y: y * scale })); // prettier-ignore
    if (!ground) return feature;
    same = false;
    const clear = ground.clear.has(String(properties.id));
    const now = { ...properties, closed: true, made: 'earth', ...(!clear && { width: WORN.wide }) };
    const left = clear ? rings : rings.flatMap((line) => cutLine(line, step, bare));
    return { type, properties: now, loadGeometry: () => left };
  });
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
    const rings = feature.loadGeometry().map((ring) => ring.map(({ x, y }) => ({ x: x * scale, y: y * scale }))); // prettier-ignore
    const [ring] = rings;
    if (!ring?.length) continue;
    if (properties.class === 'truck') {
      const turn = (Number(properties.bearing) * Math.PI) / 180;
      trucks.push(ring[0]!.x, ring[0]!.y, Math.sin(turn), -Math.cos(turn));
    } else if (type === 3 && properties.class === 'site') built.push(...rings);
    else if (type === 3) {
      const id = String(properties.id);
      grounds.push(...rings.map((ring) => ({ id, ring, clear: new Set(String(properties.clear).split(' ')) }))); // prettier-ignore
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
