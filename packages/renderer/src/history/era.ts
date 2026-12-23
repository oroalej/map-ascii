/**
 * A tile as it was in another year (SPEC.md §7). The tile geometry is built from vector-tile layers
 * (raster/geometry.ts); this makes those layers for a year of the city's timeline, so everything
 * built from them (roofs, labels, lamps, Life) belongs to that year too:
 *
 * - From `CityHistory.mapFrom` on it is the present-day tile without the buildings first seen later.
 * - Before, it is only the water that `keep` names, what the city pack says stood there, its
 *   settlements' illustrated houses (houses.ts), and, with `countryside`, illustrated grass and trees.
 */
import {
  shownIn,
  type CityHistory,
  type HistoryFeature,
  type HistoryPosition,
  type TileAddress,
} from '@atlas/shared';
import type { TileFeatureLike, TileLayerLike } from '../raster/geometry';
import {
  EXTENT,
  insidePolygon,
  lngLatToTile,
  MERCATOR_METERS,
  type TilePoint,
} from '../raster/tile-space';
import { createHouses, scatter, type House } from './houses';

type Layers = Readonly<Record<string, TileLayerLike>>;
type Properties = TileFeatureLike['properties'];

/** How far past its edges a tile holds geometry, in tile units, so neighbors meet. */
const BUFFER = 96;
/** The tile zooms at which the parts of an old year start: where their classes come into view. */
const FROM_ZOOM = { ground: 12, houses: 12, trees: 15 } as const;
/** Groves and patches of grass: one try each so many meters, how likely, and how far across, m. */
const GROVE = { pitch: 170, odds: 0.6, radius: [30, 90] } as const;
const MEADOW = { pitch: 110, odds: 0.5, radius: [18, 55] } as const;
/** Trees on their own: the same, and their crowns, m. */
const LONE = { pitch: 23, odds: 0.16, crown: [5, 10] } as const;
const TREE_LOOKS = ['palm', 'broadleaved', 'broadleaved'] as const;

const layerOf = (features: TileFeatureLike[]): TileLayerLike => ({
  extent: EXTENT,
  length: features.length,
  feature: (i) => features[i]!,
});

/** The part of a layer that `keep` says stays. */
function kept(layer: TileLayerLike, keep: (properties: Properties) => boolean): TileLayerLike {
  const features: TileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    if (keep(feature.properties)) features.push(feature);
  }
  return features.length === layer.length
    ? layer
    : { extent: layer.extent, length: features.length, feature: (i) => features[i]! };
}

/** A ring cut to the tile and its buffer (Sutherland–Hodgman). */
export function clipRing(ring: readonly TilePoint[]): TilePoint[] {
  const low = -BUFFER,
    high = EXTENT + BUFFER;
  let out = [...ring];
  for (const [axis, limit, side] of [
    ['x', low, 1],
    ['x', high, -1],
    ['y', low, 1],
    ['y', high, -1],
  ] as const) {
    const from = out;
    out = [];
    for (let i = 0; i < from.length; i++) {
      const a = from[(i + from.length - 1) % from.length]!,
        b = from[i]!;
      const da = (a[axis] - limit) * side,
        db = (b[axis] - limit) * side;
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      if (db >= 0) out.push(b);
    }
    if (out.length < 3) return [];
  }
  out.push(out[0]!);
  return out;
}

/** The pieces of a line in the tile and its buffer, whole segments at a time. */
export function clipLine(line: readonly TilePoint[]): TilePoint[][] {
  const low = -BUFFER,
    high = EXTENT + BUFFER;
  const out: TilePoint[][] = [];
  let piece: TilePoint[] | undefined;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!,
      b = line[i]!;
    const misses =
      (a.x < low && b.x < low) ||
      (a.x > high && b.x > high) ||
      (a.y < low && b.y < low) ||
      (a.y > high && b.y > high);
    if (misses) piece = undefined;
    else if (piece) piece.push(b);
    else out.push((piece = [a, b]));
  }
  return out;
}

const middleOf = (positions: readonly HistoryPosition[]): HistoryPosition => {
  const lngs = positions.map((p) => p[0]),
    lats = positions.map((p) => p[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
};

export type EraTiles = {
  /** A tile's layers in `year`; `layers` are the present-day tile's (none where it has none). */
  layers(layers: Layers, tile: TileAddress, year: number, maxZoom: number): Layers;
};

export function createEraTiles(history: CityHistory): EraTiles {
  const houses = createHouses(history);
  /** Building id → the year it was first seen. */
  const seen = new Map<string, number>();
  for (const [year, ids] of Object.entries(history.firstSeen))
    for (const id of ids) seen.set(id, Number(year));
  const keep = new Set<unknown>(history.keep);
  const lat = history.settlements[0]?.ring[0]?.[1] ?? 0;
  /** Tile units in a meter at a tile zoom, at the city's latitude. */
  const perMeter = (z: number) =>
    (EXTENT * 2 ** z) / (MERCATOR_METERS * Math.cos((lat * Math.PI) / 180));

  /** The present-day tile, without what came later. */
  const recent = (layers: Layers, year: number): Layers => {
    const there = ({ id, detail_parent }: Properties) =>
      (seen.get(String(id)) ?? 0) <= year &&
      (detail_parent === undefined || (seen.get(String(detail_parent)) ?? 0) <= year);
    return Object.fromEntries(
      Object.entries(layers).map(([name, layer]) => [name, kept(layer, there)]),
    );
  };

  const past = (layers: Layers, tile: TileAddress, year: number, maxZoom: number): Layers => {
    const features = history.features.filter((f) => shownIn(f, year));
    const settlements = history.settlements.filter((s) => shownIn(s, year));
    const replaced = new Set(features.flatMap((f) => f.replaces ?? []));
    const out: Record<string, TileLayerLike> = {};
    for (const [name, layer] of Object.entries(layers)) {
      const left = kept(
        layer,
        (p) =>
          keep.has(p.class) &&
          !replaced.has(String(p.id)) &&
          // A swimming pool is water too, but not of that time.
          !String(p.kind).startsWith('leisure='),
      );
      if (left.length) out[name] = left;
    }

    const at = ([lng, lat]: HistoryPosition) => lngLatToTile(tile, lng, lat);
    const inTile = (p: TilePoint) => p.x >= 0 && p.x < EXTENT && p.y >= 0 && p.y < EXTENT;
    const drawn: Record<'ground' | 'streets' | 'buildings' | 'poi' | 'names', TileFeatureLike[]> = {
      ground: [],
      streets: [],
      buildings: [],
      poi: [],
      names: [],
    };
    const add = (
      layer: keyof typeof drawn,
      type: 1 | 2 | 3,
      properties: Properties,
      geometry: TilePoint[][],
    ) => {
      if (geometry.length) drawn[layer].push({ type, properties, loadGeometry: () => geometry });
    };
    const polygon = (rings: readonly (readonly HistoryPosition[])[]) => {
      const cut = rings.map((ring) => clipRing(ring.map(at)));
      return cut[0]?.length ? cut.filter((ring) => ring.length) : [];
    };
    const name = (id: string, text: string, where: HistoryPosition) => {
      const p = at(where);
      if (inTile(p)) add('names', 1, { id: `${id}#name`, class: 'place_label', name: text }, [[p]]);
    };

    for (const feature of features) {
      const { geometry } = feature;
      const building = feature.class.startsWith('building');
      const ground = feature.class === 'grass' || feature.class === 'trees';
      if (building && tile.z < FROM_ZOOM.houses) continue;
      const properties = propertiesOf(feature);
      if (geometry.type === 'LineString')
        add('streets', 2, properties, clipLine(geometry.coordinates.map(at)));
      else if (geometry.type === 'Point') {
        const p = at(geometry.coordinates);
        if (inTile(p)) add('poi', 1, properties, [[p]]);
      } else
        for (const rings of geometry.type === 'Polygon'
          ? [geometry.coordinates]
          : geometry.coordinates)
          add(
            ground ? 'ground' : building ? 'buildings' : 'streets',
            3,
            properties,
            polygon(rings),
          );
    }
    for (const settlement of settlements) {
      if (settlement.name) name(settlement.id, settlement.name, middleOf(settlement.ring));
      if (tile.z < FROM_ZOOM.houses) continue;
      for (const house of houses(settlement)) {
        const p = at(house.ring[0]!);
        if (p.x < -BUFFER || p.y < -BUFFER || p.x > EXTENT + BUFFER || p.y > EXTENT + BUFFER)
          continue;
        add('buildings', 3, houseProperties(house), polygon([house.ring]));
      }
    }
    if (history.countryside && tile.z >= FROM_ZOOM.ground)
      countryside(
        tile,
        perMeter(tile.z),
        tile.z >= Math.min(FROM_ZOOM.trees, maxZoom),
        settlements.map((s) => s.ring.map(at)),
        add,
      );
    // Ground first; the draw order comes from the classes (classes.ts `priority`).
    for (const [layer, list] of Object.entries(drawn))
      if (list.length) out[`history_${layer}`] = layerOf(list);
    return out;
  };

  return {
    layers: (layers, tile, year, maxZoom) =>
      year < history.mapFrom ? past(layers, tile, year, maxZoom) : recent(layers, year),
  };
}

function propertiesOf(feature: HistoryFeature): Properties {
  const { id, class: className, kind, name, height, width, geometry } = feature;
  const properties: Properties = {
    id,
    class: className,
    past: feature.approximate ? 'guess' : 'known',
  };
  if (kind) properties.kind = kind;
  if (name) properties.name = name;
  if (height) properties.height = height;
  if (width) properties.width = width;
  // Water is named along itself, as on the present-day map.
  if (name && geometry.type !== 'LineString' && !className.startsWith('water_')) {
    const outline =
      geometry.type === 'Point'
        ? [geometry.coordinates]
        : geometry.type === 'Polygon'
          ? geometry.coordinates[0]!
          : geometry.coordinates[0]![0]!;
    [properties.label_lng, properties.label_lat] = middleOf(outline);
    properties.past_label = true;
  }
  return properties;
}

const houseProperties = (house: House): Properties => ({
  id: house.id,
  class: 'building',
  past: 'guess',
  height: house.height,
  variant: house.height > 3 ? 'gabled' : 'hipped',
});

/**
 * What the ground round an old town is filled with: groves, patches of grass, and trees on their
 * own. Most of it stays bare, so houses, streets and water stand out.
 */
function countryside(
  tile: TileAddress,
  /** Tile units in a meter: the city's, not the tile's, so every tile lays the same grid. */
  perMeter: number,
  lone: boolean,
  towns: readonly (readonly TilePoint[])[],
  add: (
    layer: 'ground' | 'poi',
    type: 1 | 3,
    properties: Properties,
    geometry: TilePoint[][],
  ) => void,
) {
  /** Every place of a grid laid on the ground, not the tile, so a grove is whole across tiles. */
  const places = (
    { pitch: meters, odds }: { pitch: number; odds: number },
    reach: number,
    each: (p: TilePoint, h: number, key: string) => void,
  ) => {
    const pitch = meters * perMeter;
    const x0 = tile.x * EXTENT,
      y0 = tile.y * EXTENT;
    for (let row = Math.floor((y0 - reach) / pitch); row * pitch < y0 + EXTENT + reach; row++)
      for (let col = Math.floor((x0 - reach) / pitch); col * pitch < x0 + EXTENT + reach; col++) {
        const key = `${meters}/${col}/${row}`;
        const h = scatter(key);
        if ((h & 255) / 255 > odds) continue;
        each(
          {
            x: (col + 0.15 + (0.7 * ((h >>> 8) & 255)) / 255) * pitch - x0,
            y: (row + 0.15 + (0.7 * ((h >>> 16) & 255)) / 255) * pitch - y0,
          },
          h,
          key,
        );
      }
  };
  for (const [className, patch] of [
    ['grass', MEADOW],
    ['trees', GROVE],
  ] as const)
    places(patch, patch.radius[1] * 1.3 * perMeter, (p, h, key) => {
      const [least, most] = patch.radius;
      const radius = (least + ((most - least) * ((h >>> 24) & 255)) / 255) * perMeter;
      const ring = Array.from({ length: 15 }, (_, i): TilePoint => {
        const angle = ((i % 14) * 2 * Math.PI) / 14;
        const r = radius * (0.65 + (0.6 * (scatter(`${key}/${i % 14}`) & 255)) / 255);
        return { x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r };
      });
      // Not where people live: a town grows into its groves year by year.
      if (towns.some((town) => [p, ...ring].some((q) => insidePolygon([town], q)))) return;
      const cut = clipRing(ring);
      if (!cut.length) return;
      const id = `history/${className}/${key}`;
      const variant = className === 'trees' && { variant: h & 256 ? 'palm' : 'broadleaved' };
      add('ground', 3, { id, class: className, ...variant }, [cut]);
    });
  if (!lone) return;
  places(LONE, 0, (p, h, key) => {
    if (p.x < 0 || p.y < 0 || p.x >= EXTENT || p.y >= EXTENT) return;
    const [least, most] = LONE.crown;
    const crown = least + ((most - least) * ((h >>> 24) & 255)) / 255;
    const id = `history/tree/${key}`;
    const variant = TREE_LOOKS[h % TREE_LOOKS.length]!;
    add('poi', 1, { id, class: 'tree', crown, height: Math.round(crown * 1.1), variant }, [[p]]);
  });
}
