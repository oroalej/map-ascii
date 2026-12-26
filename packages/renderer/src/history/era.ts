/**
 * A tile as it was in another year (SPEC.md §7). The tile geometry is built from vector-tile layers
 * (raster/geometry.ts); this makes those layers for a year of the city's timeline, so everything
 * built from them (roofs, labels, lamps, Life) belongs to that year too:
 *
 * - From `CityHistory.mapFrom` on it is the present-day tile without the buildings first seen later.
 * - Before, it is only the water that `keep` names, what the city pack says stood there, its
 *   settlements' illustrated houses (houses.ts), broken walls for ruins (ruins.ts), and, with
 *   `countryside`, illustrated grass and trees.
 * - Where satellites show how far the town had reached by then (`builtUp`, or a settlement of
 *   `today`'s houses), the present-day buildings and streets on that ground stand in for the old
 *   ones, unnamed and marked as a guess.
 */
import {
  pointInPolygon,
  ROAD_WIDTHS_M,
  shownIn,
  type CityHistory,
  type HistoryFeature,
  type HistoryPosition,
  type TileAddress,
} from '@atlas/shared';
import type { TileFeatureLike, TileLayerLike } from '../raster/geometry';
import {
  EXTENT,
  lngLatToTile,
  MERCATOR_METERS,
  signedArea,
  tileToLngLat,
  type TilePoint,
} from '../raster/tile-space';
import { beyond, centerOf, createClearings, cutOut, touches, type Clearing } from './clearings';
import { createHouses, scatter, type House } from './houses';
import { brokenWalls, RUINS } from './ruins';

type Layers = Readonly<Record<string, TileLayerLike>>;
type Properties = TileFeatureLike['properties'];

/** How far past its edges a tile holds geometry, in tile units, so neighbors meet. */
const BUFFER = 96;
/** The tile zooms at which the parts of an old year start: where their classes come into view. */
const FROM_ZOOM = { ground: 12, houses: 12, trees: 15 } as const;
/** Groves and patches of grass: one try each so many meters, how likely, and how far across, m. */
const GROVE = { pitch: 170, odds: 0.6, radius: [30, 90] } as const;
/** What is left of a grove round a clearing is too small for one below so many m². */
const LEAST_GROVE = 150;
const MEADOW = { pitch: 110, odds: 0.5, radius: [18, 55] } as const;
/** Trees on their own: the same, and their crowns, m. */
const LONE = { pitch: 23, odds: 0.16, crown: [5, 10] } as const;
/** Present-day streets are cut to the ground a town had reached in pieces this long, m. */
const STREET_STEP = 25;
const STREETS: ReadonlySet<unknown> = new Set(['road_major', 'road_mid', 'road_minor']);
/** What a present-day building or street says of itself that also goes for the one it stands for. */
const SHAPE = ['id', 'class', 'kind', 'height', 'width', 'variant', 'oneway'] as const;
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

/** A ring cut to the tile and its buffer, or to so much `less` of that. */
export function clipRing(ring: readonly TilePoint[], less = 0): TilePoint[] {
  const low = less - BUFFER,
    high = EXTENT + BUFFER - less;
  let out = [...ring];
  for (const [nx, ny, limit] of [
    [1, 0, low],
    [-1, 0, -high],
    [0, 1, low],
    [0, -1, -high],
  ] as const) {
    out = beyond(out, nx, ny, limit);
    if (!out.length) return [];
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

/** The pieces of a line on ground that `on` accepts, walked in steps. */
export function cutLine(
  line: readonly TilePoint[],
  step: number,
  on: (p: TilePoint) => boolean,
): TilePoint[][] {
  const out: TilePoint[][] = [];
  let piece: TilePoint[] | undefined;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!,
      b = line[i]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (let j = 0; j < steps; j++) {
      if (!on(at((j + 0.5) / steps))) {
        piece = undefined;
        continue;
      }
      const end = j === steps - 1 ? b : at((j + 1) / steps);
      if (!piece) out.push((piece = [j ? at(j / steps) : a, end]));
      // Straight on: the piece only grows.
      else if (j) piece[piece.length - 1] = end;
      else piece.push(end);
    }
  }
  return out;
}

/** Whether a town had reached a place by `year`, as far as satellites show; none if they don't. */
function reachedBy(
  { builtUp, settlements }: CityHistory,
  year: number,
): ((at: HistoryPosition) => boolean) | undefined {
  const rings = settlements.filter((s) => s.houses === 'today' && shownIn(s, year));
  const grid = builtUp && builtUp.years[0]! <= year ? builtUp : undefined;
  if (!grid && !rings.length) return undefined;
  return ([lng, lat]) => {
    if (grid) {
      const { years, west, north, cell, rows } = grid;
      const first = rows[Math.floor((north - lat) / cell)]?.[Math.floor((lng - west) / cell)];
      if (first && first !== '.' && years[Number(first)]! <= year) return true;
    }
    return rings.some(({ ring }) => pointInPolygon([lng, lat], [ring]));
  };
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
  /** Building id → the year it opened or was first seen. */
  const seen = new Map<string, number>();
  for (const [year, ids] of Object.entries(history.firstSeen))
    for (const id of ids) seen.set(id, Number(year));
  // A known opening is better than a first picture of the roof.
  for (const { start_year, replaces } of history.features)
    if (start_year > history.mapFrom) for (const id of replaces ?? []) seen.set(id, start_year);
  const keep = new Set<unknown>(history.keep);
  const lat = history.settlements[0]?.ring[0]?.[1] ?? 0;
  /** Tile units in a meter at a tile zoom, at the city's latitude. */
  const perMeter = (z: number) =>
    (EXTENT * 2 ** z) / (MERCATOR_METERS * Math.cos((lat * Math.PI) / 180));
  const clearings = createClearings(history, perMeter(0));

  /** The present-day tile, without what came later. */
  const recent = (layers: Layers, year: number): Layers => {
    const there = ({ id, detail_parent, start_year }: Properties) =>
      (seen.get(String(id)) ?? 0) <= year &&
      (detail_parent === undefined || (seen.get(String(detail_parent)) ?? 0) <= year) &&
      (typeof start_year !== 'number' || start_year <= year);
    return Object.fromEntries(
      Object.entries(layers).map(([name, layer]) => [name, kept(layer, there)]),
    );
  };

  /** Buildings that a record of the timeline speaks for, whether or not it is shown. */
  const spokenFor = new Set(history.features.flatMap((f) => f.replaces ?? []));

  /** Today's buildings and streets on ground the town had reached, as stand-ins for the old ones. */
  const standIns = (
    layers: Layers,
    tile: TileAddress,
    year: number,
    reached: (p: TilePoint) => boolean,
    add: (type: 2 | 3, properties: Properties, geometry: TilePoint[][]) => void,
  ) => {
    for (const layer of Object.values(layers))
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const { properties: p } = feature;
        const building = isPlainBuilding(p);
        if (!building && !STREETS.has(p.class)) continue;
        if (spokenFor.has(String(p.id)) || (seen.get(String(p.id)) ?? 0) > year) continue;
        // A street that is known to be younger is none of the old ones.
        if (!building && typeof p.start_year === 'number' && p.start_year > year) continue;
        const shape: Properties = {};
        for (const key of SHAPE) if (p[key] !== undefined) shape[key] = p[key];
        const geometry = feature.loadGeometry();
        // A building the map dates has its own record (`dated`).
        if (building && !p.start_year && geometry[0]?.length && reached(centerOf(geometry[0])))
          add(3, { ...shape, past: 'guess' }, geometry);
        else if (!building)
          add(
            2,
            shape,
            geometry.flatMap((line) => cutLine(line, STREET_STEP * perMeter(tile.z), reached)),
          );
      }
  };

  const past = (layers: Layers, tile: TileAddress, year: number, maxZoom: number): Layers => {
    const features = history.features.filter((f) => shownIn(f, year));
    const settlements = history.settlements.filter((s) => shownIn(s, year));
    const replaced = new Set(features.flatMap((f) => f.replaces ?? []));
    const reached = reachedBy(history, year);
    const onTown = reached && ((p: TilePoint) => reached(tileToLngLat(tile, p)));
    /**
     * What the present-day map itself dates, and the names of its subdivisions. Only buildings: the
     * date on a school's grounds is that of the school, which may have started somewhere else.
     */
    const dated = (p: Properties) =>
      (isPlainBuilding(p) &&
        typeof p.start_year === 'number' &&
        p.start_year <= year &&
        !spokenFor.has(String(p.id))) ||
      (p.subdivision_label === true && year >= (history.subdivisionsFrom ?? Infinity));
    const out: Record<string, TileLayerLike> = {};
    for (const [name, layer] of Object.entries(layers)) {
      const left = kept(
        layer,
        (p) =>
          (keep.has(p.class) &&
            !replaced.has(String(p.id)) &&
            // A swimming pool is water too, but not of that time.
            !String(p.kind).startsWith('leisure=')) ||
          dated(p),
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
          if (feature.kind === RUINS)
            for (const wall of brokenWalls(rings[0]!.map(at), perMeter(tile.z), feature.id)) {
              const cut = clipRing(wall);
              if (cut.length) add('buildings', 3, properties, [cut]);
            }
          else
            add(
              ground ? 'ground' : building ? 'buildings' : 'streets',
              3,
              properties,
              polygon(rings),
            );
    }
    if (onTown)
      standIns(layers, tile, year, onTown, (type, properties, geometry) =>
        add(type === 2 ? 'streets' : 'buildings', type, properties, geometry),
      );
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
    const ruins = features.flatMap(({ kind, geometry }) =>
      kind === RUINS && geometry.type === 'Polygon' ? [geometry.coordinates[0]!] : [],
    );
    if (history.countryside && tile.z >= FROM_ZOOM.ground)
      countryside(
        tile,
        perMeter(tile.z),
        tile.z >= Math.min(FROM_ZOOM.trees, maxZoom),
        (reach) => clearings(year, tile, reach),
        (points) => {
          const places = points.map((p) => tileToLngLat(tile, p));
          const within = (ring: readonly HistoryPosition[]) =>
            places.some((p) => pointInPolygon(p, [ring]));
          return (
            settlements.some((s) => within(s.ring)) ||
            // Nothing roofs a ruin, so a grove across it would hide it.
            ruins.some((r) => within(r) || r.some((p) => pointInPolygon(p, [places.slice(1)]))) ||
            (!!onTown && points.some(onTown))
          );
        },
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
    roof: kind === RUINS ? 'broken' : 'old',
  };
  if (kind) properties.kind = kind;
  if (name) properties.name = name;
  if (height) properties.height = height;
  // As the pipeline does, or a street without a width would have no surface to draw.
  const wide = width ?? ROAD_WIDTHS_M[className];
  if (wide) properties.width = wide;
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
  roof: house.iron ? 'old' : 'thatch',
});

/** A present-day building with walls of its own: no part, detail, or school and church grounds. */
const isPlainBuilding = ({ class: className, height, detail_parent }: Properties) =>
  String(className).startsWith('building') &&
  className !== 'building_part' &&
  className !== 'building_woodwork' &&
  typeof height === 'number' &&
  detail_parent === undefined;

/**
 * What the ground round an old town is filled with: groves, patches of grass, and trees on their
 * own. Most of it stays bare, so houses, streets and water stand out.
 */
function countryside(
  tile: TileAddress,
  /** Tile units in a meter: the city's, not the tile's, so every tile lays the same grid. */
  perMeter: number,
  lone: boolean,
  /** Where the year's scenes play, that far round the tile: nothing there may hide them. */
  clearings: (reach: number) => readonly Clearing[],
  /** Whether people live in this patch, its middle and then its outline: towns grow into groves. */
  settled: (points: readonly TilePoint[]) => boolean,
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
  const farthest = GROVE.radius[1] * 1.3 * perMeter;
  // A grove reaches this far into the tile, and as far out of it on its other side.
  const clear = clearings(2 * farthest);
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
      if (settled([p, ...ring])) return;
      let pieces: (readonly TilePoint[])[] = [ring];
      if (className === 'trees')
        for (const one of clear)
          if (touches(one, p, farthest)) pieces = pieces.flatMap((piece) => cutOut(piece, one));
      const smallest = LEAST_GROVE * perMeter ** 2;
      const cut = pieces
        .filter((piece) => Math.abs(signedArea(piece)) / 2 > smallest)
        .map((ring) => clipRing(ring))
        .filter((piece) => piece.length);
      if (!cut.length) return;
      const id = `history/${className}/${key}`;
      const variant = className === 'trees' && { variant: h & 256 ? 'palm' : 'broadleaved' };
      add('ground', 3, { id, class: className, ...variant }, cut);
    });
  if (!lone) return;
  places(LONE, 0, (p, h, key) => {
    if (p.x < 0 || p.y < 0 || p.x >= EXTENT || p.y >= EXTENT) return;
    const [least, most] = LONE.crown;
    const crown = least + ((most - least) * ((h >>> 24) & 255)) / 255;
    if (clear.some((one) => touches(one, p, (crown / 2) * perMeter))) return;
    const id = `history/tree/${key}`;
    const variant = TREE_LOOKS[h % TREE_LOOKS.length]!;
    add('poi', 1, { id, class: 'tree', crown, height: Math.round(crown * 1.1), variant }, [[p]]);
  });
}
