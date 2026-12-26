import {
  featureZoomBand,
  tileZoomRange,
  type BBox,
  type City,
  type LngLat,
  type SubdivisionArea,
} from '@atlas/shared';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { Geometry, MultiPolygon, Polygon, Position } from 'geojson';
import { difference } from 'polyclip-ts';
import { TILE_ZOOMS, type AtlasFeature, type AtlasProperties } from '../03-normalize';
import { buildingHeight, kindOf } from './classify';
import { clearanceWidth, localFrame } from './geo';
import type { OpenBuilding } from './open-buildings-fetch';
import { detailSelectionOf } from './site-detail';
import { inTerritory, type Territory } from './territory';

type Config = Pick<NonNullable<City['open_buildings']>, 'min_confidence' | 'offsets_m'>;
type Ring = LngLat[];
type Poly = Ring[];
/**
 * Where a footprint may not stand. `wall`: a mapped building, or one already admitted. `way`: a
 * road, path, railway or river's width, which a footprint may graze (it is trimmed). `ground`:
 * open ground somebody mapped or traced, such as a plaza, a court or a cemetery. `reserved`: a
 * site the city pack sets things up on for a season, which must stay entirely clear.
 */
type Kind = 'reserved' | 'wall' | 'way' | 'ground';
type Obstacle = {
  kind: Kind;
  shape: Poly;
  bbox: BBox;
  /** The mapped cemetery that this ground is. */
  cemetery?: AtlasProperties;
  /** A row of graves, which a tomb's roof may cover. */
  burial?: boolean;
};

/** The most of a footprint each obstacle may cover before the footprint is dropped. */
const maxCovered: Record<Kind, number> = {
  reserved: 0,
  wall: 0.1,
  way: 0.35,
  ground: 0.1,
};
/** Feature ids of machine-mapped buildings start with this, as OSM's do with `osm:`. */
export const OPEN_ID_PREFIX = 'open:';
/** Smaller footprints are sheds, vehicles, or what trimming left behind. */
export const MIN_AREA_M2 = 12;
/** What stands in a cemetery is a tomb, up to this size: a larger roof is something else. */
const MAX_TOMB_M2 = 150;
/** A family tomb with a roof on it: an estimate, for all of them. */
const TOMB_HEIGHT_M = 3;
export const TOMB_KIND = 'building=mausoleum';
const CELL_M = 40;
const RAIL_WIDTH_M = 4;
/** Below this, a corner is rounding (tile coordinates are coarser at every zoom). */
const TIDY_M = 0.03;

const openGround = new Set<AtlasProperties['class']>([
  'water_area',
  'water_river',
  'pitch',
  'parking',
  'park',
  'paving',
  'planting',
  'seating',
  'shrubs',
  'trees',
  'monument',
]);

const round = (value: number, digits: number) => Number(value.toFixed(digits));
/** To the millimeter: the polygon clipper trips over edges that nearly coincide. */
const snap = (ring: readonly LngLat[]): Ring => ring.map(([x, y]) => [round(x, 3), round(y, 3)]);

const ringArea = (ring: readonly LngLat[]) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return Math.abs(sum) / 2;
};
const polyArea = ([outer, ...holes]: Poly) =>
  ringArea(outer!) - holes.reduce((sum, hole) => sum + ringArea(hole), 0);
const boundsOf = (ring: readonly LngLat[]): BBox => {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
};

/** Items by the grid cells their bounds reach, in meters. */
class Grid<T extends { bbox: BBox }> {
  private readonly cells = new Map<string, T[]>();

  private *keys([w, s, e, n]: BBox) {
    for (let x = Math.floor(w / CELL_M); x <= Math.floor(e / CELL_M); x++)
      for (let y = Math.floor(s / CELL_M); y <= Math.floor(n / CELL_M); y++) yield `${x},${y}`;
  }

  add(item: T) {
    for (const key of this.keys(item.bbox)) {
      const cell = this.cells.get(key);
      if (cell) cell.push(item);
      else this.cells.set(key, [item]);
    }
  }

  near([w, s, e, n]: BBox): T[] {
    const found = new Set<T>();
    for (const key of this.keys([w, s, e, n]))
      for (const item of this.cells.get(key) ?? [])
        if (item.bbox[0] < e && item.bbox[2] > w && item.bbox[1] < n && item.bbox[3] > s)
          found.add(item);
    return [...found];
  }
}

const linesOf = (geometry: Geometry): Position[][] =>
  geometry.type === 'LineString'
    ? [geometry.coordinates]
    : geometry.type === 'MultiLineString'
      ? geometry.coordinates
      : [];
const polygonsOf = (geometry: Geometry): Position[][][] =>
  geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];

/** One clockwise rectangle per segment, run on by half the width so bends leave no notch. */
function corridor(line: readonly LngLat[], width: number): Ring[] {
  const half = width / 2;
  const out: Ring[] = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!;
    const [bx, by] = line[i]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    const [ux, uy] = [((bx - ax) / length) * half, ((by - ay) / length) * half];
    out.push([
      [ax - ux - uy, ay - uy + ux],
      [bx + ux - uy, by + uy + ux],
      [bx + ux + uy, by + uy - ux],
      [ax - ux + uy, ay - uy - ux],
      [ax - ux - uy, ay - uy + ux],
    ]);
  }
  return out;
}

/** The part of a ring left of the line from `a` to `b`. */
function leftOf(ring: Ring, a: LngLat, b: LngLat): Ring {
  const side = ([x, y]: LngLat) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  const out: Ring = [];
  for (let i = 1; i < ring.length; i++) {
    const [p, q] = [ring[i - 1]!, ring[i]!];
    const [sp, sq] = [side(p), side(q)];
    if (sp >= 0) out.push(p);
    if (sp > 0 !== sq > 0 && sp !== sq) {
      const t = sp / (sp - sq);
      if (t > 0 && t < 1) out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
  }
  return out.length < 3 ? [] : [...out, out[0]!];
}

/** How far a cut runs past the footprint it trims, in meters. */
const CUT_REACH_M = 1000;

/**
 * Trim a footprint to a road segment's edge: one straight cut along whichever side of the
 * (clockwise) `segment` rectangle loses least, so it keeps a clean wall facing the street.
 * Undefined if nothing is left.
 */
function cutAtEdge(shape: Poly, segment: Ring): Poly | undefined {
  const outer = shape[0]!;
  let inside = outer;
  for (let i = 1; i < segment.length && inside.length; i++)
    inside = leftOf(inside, segment[i]!, segment[i - 1]!);
  if (inside.length === 0 || ringArea(inside) < 0.01) return shape;
  let best = { area: 0, a: segment[0]!, b: segment[1]! };
  for (let i = 1; i < segment.length; i++) {
    const [a, b] = [segment[i - 1]!, segment[i]!];
    const left = leftOf(outer, a, b);
    if (left.length && ringArea(left) > best.area) best = { area: ringArea(left), a, b };
  }
  if (best.area === 0) return undefined;
  // Everything right of that side, as a box for the clipper: `leftOf` alone would leave the legs
  // of a U joined by a sliver along the road.
  const { a, b } = best;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uy] = [((b[0] - a[0]) / length) * CUT_REACH_M, ((b[1] - a[1]) / length) * CUT_REACH_M];
  const [from, to]: LngLat[] = [
    [a[0] - ux, a[1] - uy],
    [b[0] + ux, b[1] + uy],
  ] as [LngLat, LngLat];
  return cutOut(shape, [[from, to, [to[0] + uy, to[1] - ux], [from[0] + uy, from[1] - ux], from]]);
}

/**
 * A footprint without the ground another shape takes; the largest piece if that splits it.
 * Undefined if nothing is left, or the clipper can't resolve the two outlines.
 */
function cutOut(shape: Poly, other: Poly): Poly | undefined {
  // Only what reaches the footprint's bounds matters, and most shapes near it never do. This
  // also keeps a river's thousand vertices away from the clipper, which is slow.
  const [w, s, e, n] = boundsOf(shape[0]!);
  const near = other.flatMap((ring, i) => {
    let part = ring;
    for (const [a, b] of [
      [
        [w, s],
        [e, s],
      ],
      [
        [e, s],
        [e, n],
      ],
      [
        [e, n],
        [w, n],
      ],
      [
        [w, n],
        [w, s],
      ],
    ] as [LngLat, LngLat][])
      part = leftOf(part, a, b);
    return i > 0 && part.length === 0 ? [] : [snap(part)];
  });
  if (near[0]!.length === 0 || ringArea(near[0]!) < 0.01) return shape;
  try {
    const left = difference(shape, near) as Poly[];
    return left.length ? left.reduce((a, b) => (polyArea(b) > polyArea(a) ? b : a)) : undefined;
  } catch {
    return undefined;
  }
}

/** Drop repeated points and ones within a hair of the wall they sit on, spikes included. */
function tidy(ring: Ring): Ring {
  const points = ring.slice(0, -1);
  for (let i = 0; i < points.length && points.length >= 3;) {
    const [a, p, b] = [points.at(i - 1)!, points[i]!, points[(i + 1) % points.length]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    const off = length ? Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / length : 0;
    if (off < TIDY_M) {
      points.splice(i, 1);
      i = Math.max(0, i - 1);
    } else i++;
  }
  return points.length >= 3 ? [...points, points[0]!] : [];
}

/** Whether any two walls that aren't neighbors cross or touch. */
function crossesItself(ring: Ring): boolean {
  const turn = (a: LngLat, b: LngLat, c: LngLat) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const walls = ring.length - 1;
  for (let i = 0; i < walls; i++)
    for (let j = i + 2; j < walls; j++) {
      if (i === 0 && j === walls - 1) continue;
      const [a, b, c, d] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return true;
    }
  return false;
}

/** What a polygon feature is to a footprint, if it is in the way at all. */
function groundKind({ id, class: cls, height, kind }: AtlasProperties): Kind | undefined {
  // A campus or churchyard shares the building class without a height; it isn't a wall.
  if (cls.startsWith('building')) return height ? 'wall' : undefined;
  if (openGround.has(cls) || kind === 'landuse=cemetery') return 'ground';
  // Curated lawns were traced around the roofs that stand there. Farmland and OSM's broad
  // meadows weren't, and houses do stand in them.
  if (id.startsWith('cover:') && cls !== 'farmland') return 'ground';
  return undefined;
}

export type OpenBuildingStats = {
  added: number;
  bySource: Record<string, number>;
  trimmed: number;
  /** Of `added`: those in a mapped cemetery. */
  tombs: number;
  dropped: Record<'outside' | 'confidence' | 'small' | Kind | 'tree' | 'malformed', number>;
};

/** A tomb belongs to its cemetery, as the rows of graves do (cemeteries.ts): a click selects that. */
const tombOf = (cemetery: AtlasProperties) => ({
  class: 'building_part' as const,
  kind: TOMB_KIND,
  height: TOMB_HEIGHT_M,
  detail_blocked: true,
  detail_parent: cemetery.id,
  detail_selection: JSON.stringify(detailSelectionOf(cemetery)),
});

/**
 * Machine-mapped footprints (Overture's Google and Microsoft buildings) for the buildings OSM
 * lacks, as ordinary buildings with ids `open:<…>`. What is mapped or curated always wins: a
 * footprint on a mapped building, on open ground, or around a mapped tree trunk is dropped, and
 * one that grazes a road or river is trimmed to its edge. With `tombs`, those in a mapped cemetery
 * are added as the roofed tombs they are, a part of it, instead of being dropped.
 */
export function openBuildingFeatures(
  features: readonly AtlasFeature[],
  buildings: readonly OpenBuilding[],
  config: Config,
  territory: Territory,
  subdivisions: readonly SubdivisionArea[],
  reserved: readonly LngLat[][] = [],
  { idPrefix = OPEN_ID_PREFIX, tombs = false }: { idPrefix?: string; tombs?: boolean } = {},
): { features: AtlasFeature[]; stats: OpenBuildingStats } {
  const [west, south, east, north] = territory.regionBounds;
  const frame = localFrame([west, south], (south + north) / 2);
  const region = boundsOf([frame.toMeters([west, south]), frame.toMeters([east, north])]);
  const obstacles = new Grid<Obstacle>();
  const trunks = new Grid<{ bbox: BBox; at: LngLat }>();
  const add = (kind: Kind, exact: Poly, of?: Pick<Obstacle, 'cemetery' | 'burial'> | false) => {
    const shape = exact.map(snap);
    const bbox = boundsOf(shape[0]!);
    // Clip the index, not the shape: region-wide lakes and rivers reach far beyond the city.
    const inside: BBox = [
      Math.max(bbox[0], region[0]),
      Math.max(bbox[1], region[1]),
      Math.min(bbox[2], region[2]),
      Math.min(bbox[3], region[3]),
    ];
    if (inside[0] < inside[2] && inside[1] < inside[3])
      obstacles.add({ kind, shape, bbox: inside, ...of });
  };
  for (const { geometry, properties } of features) {
    const cls = properties.class;
    if (cls === 'tree' && geometry.type === 'Point') {
      const at = frame.toMeters(geometry.coordinates);
      trunks.add({ at, bbox: [at[0] - 0.01, at[1] - 0.01, at[0] + 0.01, at[1] + 0.01] });
      continue;
    }
    const width =
      cls.startsWith('road_') || cls === 'path'
        ? clearanceWidth(properties)
        : cls === 'rail'
          ? RAIL_WIDTH_M
          : cls === 'water_river' || cls === 'water_stream'
            ? (properties.width ?? 2)
            : undefined;
    if (width !== undefined)
      for (const line of linesOf(geometry))
        for (const ring of corridor(line.map(frame.toMeters), width)) add('way', [ring]);
    const kind = groundKind(properties);
    if (kind)
      for (const rings of polygonsOf(geometry))
        add(
          kind,
          rings.map((ring) => ring.map(frame.toMeters)),
          tombs && {
            ...(properties.kind === 'landuse=cemetery' && { cemetery: properties }),
            ...(properties.kind?.startsWith('burial=') && { burial: true }),
          },
        );
  }

  for (const ring of reserved) add('reserved', [ring.map(frame.toMeters)]);

  const stats: OpenBuildingStats = {
    added: 0,
    bySource: {},
    tombs: 0,
    trimmed: 0,
    dropped: {
      outside: 0,
      confidence: 0,
      small: 0,
      reserved: 0,
      wall: 0,
      way: 0,
      ground: 0,
      tree: 0,
      malformed: 0,
    },
  };
  const out: AtlasFeature[] = [];
  const ids = new Set<string>();
  // A zoom later than mapped buildings: at the first building zoom these would push the tile
  // past tippecanoe's size limit, which then thins out roads and labels to fit.
  const band = tileZoomRange(featureZoomBand('building'), TILE_ZOOMS);
  const tippecanoe = { layer: 'buildings' as const, ...band, minzoom: band.minzoom + 1 };
  const tombTiles = {
    layer: 'buildings' as const,
    ...tileZoomRange(featureZoomBand('building_part'), TILE_ZOOMS),
  };
  const properties = {
    class: 'building' as const,
    kind: kindOf({ building: 'yes' })!,
    height: buildingHeight({ building: 'yes' }, 'building')!,
  };

  building: for (const building of buildings) {
    if ((building.confidence ?? 1) < config.min_confidence) {
      stats.dropped.confidence++;
      continue;
    }
    const [dx, dy] = config.offsets_m?.[building.source] ?? [0, 0];
    const ring = snap(
      building.ring.map((p): LngLat => {
        const [x, y] = frame.toMeters(p);
        return [x + dx, y + dy];
      }),
    );
    const bbox = boundsOf(ring);
    const center = frame.toLngLat([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]);
    if (!inTerritory(...center, territory)) {
      stats.dropped.outside++;
      continue;
    }
    const area = ringArea(ring);
    if (area < MIN_AREA_M2) {
      stats.dropped.small++;
      continue;
    }
    let shape: Poly = [ring];
    const near = obstacles.near(bbox);
    const middle = frame.toMeters(center);
    const cemetery =
      area <= MAX_TOMB_M2
        ? near.find(
            (o) =>
              o.cemetery &&
              booleanPointInPolygon(middle, { type: 'Polygon', coordinates: o.shape }),
          )
        : undefined;
    for (const kind of ['reserved', 'wall', 'ground', 'way'] as const) {
      const before = polyArea(shape);
      for (const o of near) {
        if (o.kind !== kind || o === cemetery || (cemetery && o.burial)) continue;
        const left = kind === 'way' ? cutAtEdge(shape, o.shape[0]!) : cutOut(shape, o.shape);
        if (!left) {
          stats.dropped[kind]++;
          continue building;
        }
        shape = left;
      }
      if (before - polyArea(shape) > area * maxCovered[kind]) {
        stats.dropped[kind]++;
        continue building;
      }
    }
    shape = shape.map(tidy).filter((r) => r.length > 0);
    if (shape.length === 0 || shape.some(crossesItself)) {
      stats.dropped.malformed++;
      continue;
    }
    if (polyArea(shape) < MIN_AREA_M2) {
      stats.dropped.small++;
      continue;
    }
    const inMeters: Polygon = { type: 'Polygon', coordinates: shape };
    if (trunks.near(bbox).some(({ at }) => booleanPointInPolygon(at, inMeters))) {
      stats.dropped.tree++;
      continue;
    }
    if (polyArea(shape) < area - 0.01) stats.trimmed++;
    add('wall', shape);

    const id = `${idPrefix}${building.id.replaceAll('-', '').slice(0, 12)}`;
    if (ids.has(id)) throw new Error(`Duplicate open building id: ${id} (${building.id})`);
    ids.add(id);
    const subdivision = subdivisions.find((a) =>
      booleanPointInPolygon(center, a.geometry as Polygon | MultiPolygon),
    );
    out.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: shape.map((r) =>
          r.map((p): Position => frame.toLngLat(p).map((v) => round(v, 7))),
        ),
      },
      properties: {
        id,
        ...(cemetery ? tombOf(cemetery.cemetery!) : properties),
        ...(subdivision && { subdivision: subdivision.name }),
        ...(subdivision?.approximate && { subdivision_approx: true }),
      },
      tippecanoe: { ...(cemetery ? tombTiles : tippecanoe) },
    });
    stats.added++;
    if (cemetery) stats.tombs++;
    stats.bySource[building.source] = (stats.bySource[building.source] ?? 0) + 1;
  }
  return { features: out, stats };
}
