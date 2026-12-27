/**
 * Decoded vector tile â†’ typed arrays for the cell pass. Runs in the tile worker; kept free of
 * worker and GL APIs so it can be unit-tested.
 *
 * Positions stay tile-local (0â€“EXTENT, with tippecanoe's buffer beyond) as Int16, and the cell
 * pass maps them with a per-tile matrix computed in float64, so precision holds at z19.
 */
import {
  parseUtilityRecord,
  parseDetailSelection,
  isLitRoad,
  TILE_EXTENT as EXTENT,
  MERCATOR_METERS,
  metersPerUnit,
  tileToLngLat,
  lngLatToTile,
  type UtilityRecord,
  featureZoomBand,
  LIFE_SITE_KINDS,
  type ZoomBand,
  FRONTAGE_KINDS,
  vendorAccessRestricted,
  type FrontageKind,
  type OldTreeLook,
} from '@atlas/shared';
import { parseSignalLayout } from '@atlas/shared';
import {
  parseControllerSeed,
  parseSignalStops,
  decodeCrossingController,
  decodeCrossingSignal,
} from '@atlas/shared';
import earcut from 'earcut';
import {
  isResidentialBuilding,
  isResidentialStreet,
  isRoofCandidate,
  isCompactRoof,
  neighborhoodSites,
  residentialSite,
  packResidentialSites,
  type ResidentialSite,
  type ResidentialSites,
} from '../fireworks-sites';
import {
  isRoofBuilding,
  parseRoofPlan,
  quarterAt,
  roofFrame,
  type Quarter,
  type Quarters,
  type RoofColor,
  type RoofColors,
  type TreePlace,
} from '@atlas/shared';
import {
  foldRoofAngle,
  roofAngleByte,
  roofBounds,
  roofParameters,
  packRoofSurface,
  RoofShape,
  partitionRoofTriangles,
  plannedRoofFrame,
  type RoofSurfaceFrame,
} from './roofs';
import { ROOF_REACH } from '../glyphs/roofs';
import { forecourt, FUEL, roofLook } from './roof-looks';
import { roofPaint, tracedColor } from './roof-paints';
import {
  cellClassName,
  classId,
  Flags,
  Marking,
  markingByte,
  markerFor,
  PAINTED_CLASSES,
  OLD_ROOF_PAINTS,
  PastBit,
  PavingVariant,
  GUESSED_PAINTS,
  variantCode,
  TREE_BAND,
  WalkVariant,
  type RenderClass,
} from '../classes';
import { LabelRank, LANDMARK_LABEL_BAND, labelText, MONUMENT_LABEL_BAND } from '../labels';
import {
  CANAL_KIND,
  LifeBuilder,
  graveSeed,
  LifeLine,
  lifeLineFor,
  lifeTransferables,
  encodeSeasonalPayload,
  placeFor,
  plazaClasses,
  roostClasses,
  type LifeGeometry,
  type SeasonalPayload,
} from '../life/geometry';
import { HUMP_STRIDE, type HumpStreet } from '../life/hump-sites';
import { CROWN_LIGHT, ROAD_AREA_ZOOM, ROOF_ZOOM, SWAY } from '../glyphs/select';
import { RoadAccess, stripRing } from '../life/terrain';
import {
  finalizeControlledCrossings,
  controlledCrossingConnectors,
} from '../life/crossing-geometry';
import { WIND_PRESETS, WIND_VARIATION } from '../life/wind';
import {
  CROSSING_WALK_PAST_M,
  DEFAULT_ROAD_WIDTH_M,
  FLOOD,
  SHOP,
  ROAD_SPLIT_CLEARANCE_M,
  LIFE_TILE_MIN_ZOOM,
} from '../life/config';
import { habitatOf } from '../life/birds';
import { DRIVE_CODE, ROAD_RIBBON_ZOOM, RoadRank, RoadShape, type RoadMesh } from './road-records';
import { deckBands, deckJoints, findDecks, packDecks, type Creek, type Crossing } from './bridges';
import { DECK, DeckKind } from './deck-records';
import { RoadBuilder, roadRank } from './roads';
import { lotAisles } from './lot-aisles';
import { markMallLots } from './lot-malls';
import {
  bendRoads,
  buildingsNear,
  CURVE_M,
  distinct,
  restoreJoints,
  roomBeside,
  roundLine,
  type NearBuildings,
  type RoadPath,
} from './road-lines';
import { bankMesh, isRiver, packBanks, riverBanks, type BankMesh, type River } from './banks';
import { tileMarks } from './tile-marks';
import { bankClumps, CLUMPS } from './bank-trees';
import { creekBands } from './creek-trees';
import { GroundKind } from './grounds';
import { plantedSeed } from './groves';
import { DRIVES, driveways, type DriveStreet, type House } from './driveways';
import { emptyLots, lotBars } from './empty-lots';
import {
  barrierKind,
  gateAcross,
  lotFronts,
  openRoof,
  packRaised,
  Raised,
  type RaisedRecord,
} from './raised-records';
import { isEmpty, isHome, type WallBox } from './homes';
import {
  hidesOf,
  placedSeed,
  streetTrees,
  vergeOf,
  type Hoarding,
  type TreePlaces,
} from './street-trees';
import { GlowBuilder, litBy, Lit } from './glow';
import { giantsAmong } from './old-trees';
import { quietPlaces, shoreTrees, type Shore } from './shore-trees';
import { dustNear, TRACK_M, type DirtRoad } from './dirt';
import { crownTree, dustyKind, packTrees, type TreeRecord } from './tree-records';
import {
  hashString,
  ID_BITS,
  insidePolygon,
  placeOn,
  ringCentroid,
  sidewalkLine,
  signedArea,
  type TilePoint,
} from './tile-space';
import { NAME_BENDS, streetRuns, type Run } from './street-names';
import { wallRecords } from './wall-records';
import { LampState, placeSeed, placeTileLamps, type LitLine } from '../life/lights';
import { LONE, placeLoneLamps, type Cottage, type Lane } from './lone-lamps';
import { placePromenadeLamps, type Promenade } from './promenades';
import { RiverPart } from '../life/river-look';

const CROWN_SWEEP_FACTOR =
  1 +
  Math.max(...Object.values(WIND_PRESETS)) *
    (1 + WIND_VARIATION.breathe) *
    Math.hypot(SWAY.bend, SWAY.flutter * 0.8);

export * from './tile-space';

/** What a crown can stand by (raster/shore-trees.ts), and what of it is no pond. */
const SHORES: ReadonlySet<string> = new Set(['water_river', 'water_stream', 'water_area']);

/** Layers the renderer doesn't draw yet: event pins arrive with the timeline (Phase 4). */
export const skippedLayers: ReadonlySet<string> = new Set(['events']);

export type GeometryArrays = {
  /** Crown (2 Float32) or roof (4 Int16, with float fallback) components per vertex. */
  surface?: Float32Array | Int16Array;
  surfaceSize?: 2 | 4;
  /** Distance step in meters for packed roof surfaces; endScale uses 1/32767. */
  surfaceScale?: number;
  /** x, y per vertex. */
  positions: Int16Array;
  /** class id, height (m, 0â€“255), flags, variant (or ridge angle) per vertex. */
  meta: Uint8Array;
  /** Feature index (1-based; 0 = none) per vertex. */
  ids: Uint32Array;
  /** Crown reach from the trunk in tile units, or a pitched roof's half width in 1/8 m; else zero. */
  ridge: Int16Array;
};

/**
 * A name to place: at the pipeline's anchor (`label_lng`/`label_lat`), or at a place label's
 * point. It shows while the zoom is inside `band`.
 */
export type TileLabel = {
  id: number;
  text: string;
  rank: LabelRank;
  lng: number;
  lat: number;
  band: ZoomBand;
  /** Streets: the direction of the run the name sits on (radians, tile y down). */
  angle?: number;
  /** The ends of that run, which a name keeps within (raster/street-names.ts). */
  run?: readonly [readonly [number, number], readonly [number, number]];
};

const STREET_MINOR_BANDS: Readonly<Record<string, ZoomBand>> = {
  road_mid: { min: 17.5 },
  road_minor: { min: 18 },
  path: { min: 18.5 },
};

/** A crossing's walkable cut reaches this far past each side of its mapped width, m. */
const CROSSING_CUT_M = 1.5;

/**
 * How a street's name ranks and when it shows, from its class and OSM kind (`highway=â€¦`): only
 * the key streets are named at the Street level. Major roads show from the District level (z14)
 * and secondary roads from z15.5. Tertiary roads (and middle roads of unknown kind) wait for the
 * Place level (z17.5), other streets for z18, and paths for z18.5.
 */
export function streetLabel(
  className: string,
  kind: unknown,
): { rank: LabelRank; band: ZoomBand } | undefined {
  if (className === 'road_major') return { rank: LabelRank.roadMajor, band: { min: 14 } };
  const highway =
    typeof kind === 'string' && kind.startsWith('highway=')
      ? kind.slice('highway='.length).replace(/_link$/, '')
      : undefined;
  if (className === 'road_mid' && highway === 'secondary') {
    return { rank: LabelRank.street, band: { min: 15.5 } };
  }
  const band = STREET_MINOR_BANDS[className];
  return band && { rank: LabelRank.streetMinor, band };
}

type Rings = readonly TilePoint[][];
/** The run that each named street's line has for its name, by its rings: its longest one's, if it is in pieces. */
function nameRuns(features: readonly TileFeature[], bends: number): Map<Rings, Run> {
  const named = new Map<string, Rings[]>();
  for (const { feature, rings } of features) {
    const { name, class: className, past } = feature.properties;
    if (feature.type !== 2 || typeof name !== 'string' || !name.trim()) continue;
    if (!/^(road|path)/.test(String(className))) continue;
    const street = `${name} ${past ?? ''}`;
    const all = named.get(street);
    if (all) all.push(rings);
    else named.set(street, [rings]);
  }
  const lengthOf = ({ from, to }: Run) => Math.hypot(to.x - from.x, to.y - from.y);
  const found = new Map<Rings, Run>();
  for (const pieces of named.values()) {
    const runs = streetRuns(pieces.flat(), bends);
    let i = 0;
    for (const rings of pieces) {
      for (const run of runs.slice(i, (i += rings.length))) {
        const best = found.get(rings);
        if (run && (!best || lengthOf(run) > lengthOf(best))) found.set(rings, run);
      }
    }
  }
  return found;
}

const OLD_STREET_LABEL = { rank: LabelRank.street, band: { min: 15.5 } } as const;

/** The rank of a place name, by what it names (the pipeline's `place` and subdivision flag). */
export function placeRank(place: unknown, subdivisionLabel: unknown): LabelRank {
  if (place === 'province') return LabelRank.province;
  if (place === 'city' || place === 'town') return LabelRank.city;
  if (subdivisionLabel === true) return LabelRank.subdivision;
  return LabelRank.place;
}

/** Flat features: areas, lines, and points. */
export type GroundGeometry = {
  fills: GeometryArrays & { indices: Uint32Array };
  lines: GeometryArrays;
  points: GeometryArrays;
};

export type TileGeometry = GroundGeometry & {
  /** Mapped home anchors for atmospheric fireworks, independent of Life simulation. */
  residential?: ResidentialSites;
  /** Static hardware stays outside Life so it is never cloned to the simulation worker. */
  utilities?: readonly UtilityRecord[];
  seasonal?: SeasonalPayload;
  /**
   * Tree crowns, flat, kept apart from the ground: the crown pass draws them again every frame,
   * swaying in the wind (passes.ts `crownPass`). Each vertex's `ridge` is its distance from the
   * trunk in tile units, how far it swings.
   */
  crowns: GeometryArrays & { indices: Uint32Array; surface: Float32Array };
  /** The same trees, a record each (raster/tree-records.ts), for the tree layer (trees.ts). */
  trees?: Float32Array;
  /** The buildings' walls (raster/wall-records.ts), for the shadow layer (shadows.ts). */
  walls?: Int16Array;
  /** Where its street paint and other small things are (raster/tile-marks.ts), for the legend. */
  marks?: Float32Array;
  /**
   * What its rivers leave dry when they are low, and cover when they are high (raster/banks.ts):
   * empty where they are only lines, which have their gravel in the cells.
   */
  banks?: BankMesh;
  /** Whether any of it is mapped woods, which the tree layer fills. */
  woods?: true;
  /** Its crowns beside water (raster/shore-trees.ts), in the archive's finest tiles only. */
  shoreTrees?: Float32Array;
  /** Its homes (raster/homes.ts), for the lights in their windows. */
  homes?: Float32Array;
  /** Its roofs on columns, walls and gates (raster/raised-records.ts), for a map that leans. */
  raised?: Float32Array;
  /** What of it is lit at night (raster/glow.ts), for the city's glow from afar. */
  glow?: Float32Array;
  /**
   * Region-only features (the pipeline's `region` flag), kept apart: they are tiled only to
   * `REGION_TILE_MAX_ZOOM`, and deeper views draw them from that zoom's tile under the
   * view's own tiles.
   */
  region: GroundGeometry & { roads?: RoadMesh };
  /** Streets as smooth ribbons and their paint (raster/roads.ts); none in coarse tiles. */
  roads?: RoadMesh;
  labels: TileLabel[];
  /** Lines and places for the life layer's agents (life/geometry.ts). */
  life: LifeGeometry;
};

export type TileFeatureLike = {
  type: 0 | 1 | 2 | 3;
  properties: Record<string, string | number | boolean>;
  loadGeometry(): TilePoint[][];
};
export type TileLayerLike = {
  extent: number;
  length: number;
  feature(i: number): TileFeatureLike;
};

/**
 * What the renderer tells the app about a feature under the pointer: enough for a tooltip and
 * the info panel's basics, without keeping whole tiles on the main thread.
 */
export type FeatureInfo = {
  /** Feature id, e.g. `osm:way/123`. */
  id: string;
  class: string;
  name?: string;
  subdivision?: string;
  /** The subdivision comes from an approximate area, not a mapped boundary. */
  subdivisionApprox?: boolean;
  /** The curated landmark (`landmark/<slug>`) joined to this feature. */
  landmarkId?: string;
  /** OSM kind, e.g. `amenity=school`. */
  kind?: string;
  height?: number;
  /** Walkable detail surfaces resolve pointer selection to this parent area. */
  parentId?: string;
  /** A heritage landmark: the Heritage legend entry lights its whole footprint. */
  heritage?: true;
  /** A curated landmark or heritage site: the Landmark legend entry lights its footprint. */
  notable?: true;
};

/** A feature's info from its tile properties. */
export function featureInfo(
  id: string,
  className: string,
  p: Record<string, string | number | boolean>,
): FeatureInfo {
  const info: FeatureInfo = { id, class: className };
  if (typeof p.name === 'string') info.name = p.name;
  if (typeof p.subdivision === 'string') info.subdivision = p.subdivision;
  if (p.subdivision_approx === true) info.subdivisionApprox = true;
  if (typeof p.landmark_id === 'string') info.landmarkId = p.landmark_id;
  if (typeof p.kind === 'string') info.kind = p.kind;
  if (typeof p.height === 'number' && p.height > 0) info.height = p.height;
  if (typeof p.detail_parent === 'string') info.parentId = p.detail_parent;
  if (p.heritage === true) info.heritage = true;
  if (p.notable === true) info.notable = true;
  return info;
}

/** Assigns each feature id string a stable 1-based index, shared across tiles. */
export function createIdRegistry() {
  const indices = new Map<string, number>();
  let fresh: FeatureInfo[] = [];
  return {
    /** The feature's index; `info` describes it the first time it is seen. */
    index(id: string, info: () => FeatureInfo = () => ({ id, class: '' })): number {
      let i = indices.get(id);
      if (i === undefined) {
        i = indices.size + 1;
        indices.set(id, i);
        fresh.push(info());
      }
      return i;
    },
    /** Features registered since the last call, in index order. */
    takeNew(): FeatureInfo[] {
      const out = fresh;
      fresh = [];
      return out;
    },
  };
}
export type IdRegistry = ReturnType<typeof createIdRegistry>;

/** Pack a feature index into RGBA bytes (the id buffer's layout); `unpackId` is its inverse. */
export const packId = (i: number): [number, number, number, number] => [
  i & 255,
  (i >>> 8) & 255,
  (i >>> 16) & 255,
  (i >>> 24) & 255,
];
/**
 * A plain building's vertices also carry a paint number (theme.ts `roofPaints`) in the id's top
 * byte, so a street of houses isn't one color. It comes from the feature's own id: the same house
 * keeps its paint in every tile, zoom and visit. It is an impression, not survey data.
 */
export const paintedId = (index: number, featureId: string): number =>
  (index | ((1 + ((hashString(featureId) >>> 7) % GUESSED_PAINTS)) << ID_BITS)) >>> 0;

/**
 * A building from before the present-day map (history/): in the roofs of its time or its own class
 * color, with nothing of today on it, and dimmed cell by cell where it is a guess (`PastBit`).
 */
const pastId = (
  index: number,
  featureId: string,
  painted: boolean,
  properties: TileFeatureLike['properties'],
): number => {
  const paints = OLD_ROOF_PAINTS[properties.roof as keyof typeof OLD_ROOF_PAINTS];
  const paint = paints && paints[hashString(featureId) % paints.length]!;
  const id = !painted ? index : paint ? index | (paint << ID_BITS) : paintedId(index, featureId);
  const bits = PastBit.past | (properties.past === 'guess' ? PastBit.guess : 0);
  return (id | (bits << ID_BITS)) >>> 0;
};

class Builder {
  surface: Float32Array | undefined;
  positions: number[] = [];
  meta: number[] = [];
  ids: number[] = [];
  ridge: number[] | undefined;
  indices: number[] = [];

  get count() {
    return this.positions.length / 2;
  }

  vertex(
    x: number,
    y: number,
    cls: number,
    height: number,
    flags: number,
    id: number,
    variant = 0,
    ridge = 0,
    frame?: RoofSurfaceFrame,
  ) {
    const roundedX = Math.round(x),
      roundedY = Math.round(y);
    // A roof has its half width there, for how large to draw it (shaders/cell.ts).
    const reach = frame ? frame.halfWidth * ROOF_REACH : ridge;
    if (reach) (this.ridge ??= [])[this.count] = reach;
    if (frame) {
      const offset = this.count * 4;
      if (!this.surface || this.surface.length < offset + 4) {
        const next = new Float32Array(Math.max(offset + 4, (this.surface?.length ?? 128) * 2));
        if (this.surface) next.set(this.surface);
        this.surface = next;
      }
      const px = roundedX - frame.cx,
        py = roundedY - frame.cy;
      this.surface[offset] = (px * frame.ux + py * frame.uy) * frame.unit;
      this.surface[offset + 1] = (py * frame.ux - px * frame.uy) * frame.unit;
      this.surface[offset + 2] = frame.ridgeHalf;
      this.surface[offset + 3] = frame.endScale;
    }
    this.positions.push(roundedX, roundedY);
    this.meta.push(cls, height, flags, variant);
    this.ids.push(id);
  }

  finish(): GeometryArrays {
    const packed = this.surface ? packRoofSurface(this.surface, this.count) : undefined;
    const positions = new Int16Array(this.positions.length);
    for (let i = 0; i < positions.length; i++)
      positions[i] = Math.max(-32768, Math.min(32767, this.positions[i]!));
    // Only crowns and pitched roofs have one: other meshes need no temporary JS array.
    const ridge = new Int16Array(this.count);
    if (this.ridge)
      for (let i = 0; i < ridge.length; i++)
        ridge[i] = Math.max(-32768, Math.min(32767, Math.round(this.ridge[i] ?? 0)));
    return {
      ...(packed ? { ...packed, surfaceSize: 4 as const } : {}),
      positions,
      meta: new Uint8Array(this.meta),
      ids: new Uint32Array(this.ids),
      ridge,
    };
  }
}

/**
 * Group rings into polygons: a ring with the first ring's orientation starts a polygon, the
 * other orientation is a hole in the current one. Degenerate rings are dropped.
 */
export function classifyRings(rings: readonly TilePoint[][]): TilePoint[][][] {
  const polygons: TilePoint[][][] = [];
  let current: TilePoint[][] | undefined;
  let ccw: boolean | undefined;
  for (const ring of rings) {
    const area = signedArea(ring);
    if (area === 0) continue;
    ccw ??= area < 0;
    if (ccw === area < 0) {
      current = [ring];
      polygons.push(current);
    } else {
      current?.push(ring);
    }
  }
  return polygons;
}

const isBuilding = (cls: string) => cls.startsWith('building');
/** The kind of shop that lights up before dawn (`schedules.bakery`). */
const EARLY_SHOP_KIND = 'shop=bakery';

/** Direction the light comes from, in tile coordinates (y down): from the south-east. */

/** Sides of a tree's crown. */
const CROWN_SIDES = 24;
/**
 * Sides of the polygon it is drawn as in the cells, by every other point of its outline. Few: a city
 * has tens of thousands of crowns, and what people see of them is drawn by drawings/trees.ts.
 */
export const CROWN_CELL_SIDES = CROWN_SIDES / 2;
/**
 * What a crown keeps parked cars out of: a ring of straight sides around a circle of 1. The bats and
 * the pigeons know a crown by its count of points (wildlife/roost-trees.ts, wildlife/plaza-ground.ts).
 */
const CROWN_CIRCLE = Array.from({ length: CROWN_SIDES + 1 }, (_, i) => {
  const angle = (i * 2 * Math.PI) / CROWN_SIDES,
    r = 1 / Math.cos(Math.PI / CROWN_SIDES);
  return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
});

/** Mulberry32: a small seeded generator of numbers in [0, 1). */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A tree's crown outline: a closed ring of `CROWN_SIDES` points around `center` (its first point
 * repeated last), lobed and a little oval like a real canopy, its shape picked by `seed`. Its
 * mean radius is `radius`, so the crown keeps the tree's diameter.
 */
export function crownRing(center: TilePoint, radius: number, seed: number): TilePoint[] {
  const next = random(seed);
  const lobes = 3 + Math.floor(next() * 3);
  const phase1 = next() * 2 * Math.PI;
  const phase2 = next() * 2 * Math.PI;
  const stretch = 0.88 + next() * 0.24;
  const axis = next() * Math.PI;
  const shape = Array.from({ length: CROWN_SIDES }, (_, i) => {
    const a = (-2 * Math.PI * i) / CROWN_SIDES;
    const lumps =
      1 +
      0.14 * Math.sin(lobes * a + phase1) +
      0.07 * Math.sin((lobes + 2) * a + phase2) +
      0.05 * (next() - 0.5);
    // Stretched along `axis`, squeezed across it.
    const along = Math.cos(a - axis);
    const across = Math.sin(a - axis);
    const oval = Math.hypot(along * stretch, across / stretch);
    return { a, r: lumps * oval };
  });
  const mean = shape.reduce((sum, { r }) => sum + r, 0) / shape.length;
  const ring = shape.map(({ a, r }) => ({
    x: center.x + (radius * r * Math.cos(a)) / mean,
    y: center.y + (radius * r * Math.sin(a)) / mean,
  }));
  return [...ring, ring[0]!];
}

/** Triangles over a closed ring's points (indices into the ring; the lobes aren't convex). */
export const ringTriangles = (ring: readonly TilePoint[]): number[] =>
  earcut(ring.slice(0, -1).flatMap((p) => [p.x, p.y]));

/** Points every `step` along a line, from its start (a tree row's trees). */
export function pointsAlong(line: readonly TilePoint[], step: number): TilePoint[] {
  const out: TilePoint[] = [];
  if (line.length === 0 || !(step > 0)) return out;
  out.push(line[0]!);
  let carry = 0; // distance walked since the last point
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let at = step - carry;
    while (at <= length) {
      const t = at / length;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      at += step;
    }
    carry = length - (at - step);
  }
  return out;
}

/**
 * A pitched roof's frame, from its principal axis and oriented bounds. Physical distances
 * are written directly to the surface buffer; `angle` is the ridge direction byte.
 */
export function roofRidge(
  ring: readonly TilePoint[],
  shape: number = RoofShape.gabled,
  unitMeters = 1,
): RoofSurfaceFrame {
  let folded = foldRoofAngle(principalAxis(ring).theta);
  let box = roofBounds(ring, folded);
  if (box.halfWidth > box.halfLength) {
    folded = foldRoofAngle(folded + Math.PI / 2);
    box = roofBounds(ring, folded);
  }
  const ux = Math.cos(folded),
    uy = Math.sin(folded);
  const parameters = roofParameters(
    Math.max(0.001, box.halfLength),
    Math.max(0.001, box.halfWidth),
    shape,
  );
  return {
    cx: box.center.x,
    cy: box.center.y,
    ux,
    uy,
    unit: unitMeters,
    halfWidth: box.halfWidth * unitMeters,
    ridgeHalf: parameters.ridgeHalf * unitMeters,
    endScale: parameters.endScale,
    angle: roofAngleByte(folded),
  };
}

/**
 * The box about a building, the way its walls stand: its light comes from there (drawings/light-field.ts).
 * It is no larger than the building itself, so one with wings doesn't fill the yard between them with light.
 */
export function wallBox(ring: readonly TilePoint[]): WallBox {
  const angle = longestWall(ring);
  const { center, halfLength, halfWidth } = roofBounds(ring, angle);
  const fills = Math.sqrt(
    Math.min(1, Math.abs(signedArea(ring)) / 2 / Math.max(4 * halfLength * halfWidth, 1e-6)),
  );
  const long = halfLength * fills;
  return [center.x, center.y, Math.cos(angle) * long, Math.sin(angle) * long, halfWidth * fills];
}

/** How far past its edges a tile has what is there (tippecanoe's default buffer), tile units. */
const MARGIN = EXTENT * (5 / 256);
/** From this zoom on tiles have a building's look; those of the zooms past it lie within them. */
const LOOKS_FROM = 14;
/** What a roof goes by where nobody knows what stands round it. */
const ANYWHERE = { quarter: 'town', estate: 0 } as const;
/**
 * Whether some tile has only a part of a footprint: this one, its neighbor, or one at another zoom.
 * Each of them comes to the same answer, so a building on a tile's border looks alike in all of them.
 */
export function cutBySome(
  ring: readonly TilePoint[],
  tile: { x: number; y: number; z: number },
  maxZoom: number,
): boolean {
  return (['x', 'y'] as const).some((axis) => {
    const all = ring.map((p) => p[axis]);
    const [low, high] = [Math.min(...all), Math.max(...all)];
    for (let z = Math.min(LOOKS_FROM, maxZoom); z <= maxZoom; z++) {
      // The tiles of that zoom, in this one's units: a building may be on either side of an edge.
      const size = EXTENT * 2 ** (tile.z - z), margin = MARGIN * 2 ** (tile.z - z); // prettier-ignore
      const start = tile[axis] * EXTENT;
      const last = Math.floor((start + high + margin) / size);
      for (let k = Math.ceil((start + low - margin) / size); k <= last; k++) {
        const edge = k * size - start;
        // A unit to spare, as each zoom rounds to its own.
        const reach = margin - 2 ** Math.max(0, tile.z - z);
        if ((low < edge + reach && high >= edge + reach) || (high > edge - reach && low <= edge - reach)) return true; // prettier-ignore
      }
    }
    return false;
  });
}

/** The way a footprint's longest wall goes, leaving out where a tile's edge cut it. */
function longestWall(ring: readonly TilePoint[]): number {
  let longest = 0,
    angle = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!,
      b = ring[i]!;
    const cut = (p: number, q: number) => p === q && (p <= 0 || p >= EXTENT);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length <= longest || cut(a.x, b.x) || cut(a.y, b.y)) continue;
    longest = length;
    angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  return angle;
}
/** The direction byte of that. */
export const wallAngle = (ring: readonly TilePoint[]): number => roofAngleByte(longestWall(ring));

/**
 * A ring's principal axis through its vertex centroid (`cx`, `cy`): the unit vector (`ux`, `uy`)
 * along its long side, at angle `theta`.
 */
export function principalAxis(ring: readonly TilePoint[]) {
  const n =
    ring.length > 1 && ring[0]!.x === ring.at(-1)!.x && ring[0]!.y === ring.at(-1)!.y
      ? ring.length - 1
      : ring.length;
  let cx = 0,
    cy = 0;
  for (let i = 0; i < n; i++) {
    cx += ring[i]!.x / n;
    cy += ring[i]!.y / n;
  }
  let sxx = 0,
    syy = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = ring[i]!.x - cx,
      dy = ring[i]!.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { cx, cy, ux: Math.cos(theta), uy: Math.sin(theta), theta };
}

/** A parking lot's stalls: this far apart along a row, and rows this far apart, m. */
export const STALL = { width: 2.7, row: 8 } as const;

/**
 * Stalls over a parking lot for the life layer's parked vehicles: rows along the lot's long
 * axis, centered on it, each stall facing across the row (alternating by row). Only stalls
 * inside the lot and inside the tile (not its buffer) are kept.
 */
export function parkingStalls(
  polygon: readonly (readonly TilePoint[])[],
  unitMeters: number,
): { p: TilePoint; hx: number; hy: number }[] {
  const outer = polygon[0];
  if (!outer || outer.length < 3) return [];
  const { cx, cy, ux, uy } = principalAxis(outer);
  // (vx, vy) is across the rows.
  const [vx, vy] = [-uy, ux];
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const q of outer) {
    const u = (q.x - cx) * ux + (q.y - cy) * uy;
    const v = (q.x - cx) * vx + (q.y - cy) * vy;
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  const du = STALL.width / unitMeters;
  const dv = STALL.row / unitMeters;
  const columns = Math.floor((u1 - u0) / du);
  const rows = Math.max(1, Math.floor((v1 - v0) / dv));
  const out: { p: TilePoint; hx: number; hy: number }[] = [];
  for (let r = 0; r < rows; r++) {
    const v = (v0 + v1) / 2 + (r - (rows - 1) / 2) * dv;
    const facing = r % 2 === 0 ? 1 : -1;
    for (let c = 0; c < columns; c++) {
      const u = (u0 + u1) / 2 + (c - (columns - 1) / 2) * du;
      const p = { x: cx + u * ux + v * vx, y: cy + u * uy + v * vy };
      if (p.x < 0 || p.x >= EXTENT || p.y < 0 || p.y >= EXTENT) continue;
      if (insidePolygon(polygon, p)) out.push({ p, hx: vx * facing, hy: vy * facing });
    }
  }
  return out;
}

const roadClasses = new Set<string>(['road_major', 'road_mid', 'road_minor']);
/** Sidewalks keep to a street's edge as it is drawn; cells and feet need fewer points for it. */
const SIDEWALK_ROUNDING = { step: Math.PI / 6, off: CURVE_M };
/** And less than a cell off is close enough for a street's own cells, and for its ground. */
const ROAD_ROUNDING = { step: Math.PI / 6, off: 2 * CURVE_M };

/** A street of a tile, by the lines it has there. */
type TileRoad = {
  /** What traffic takes: the mapped points, and the joints with other streets. */
  lines: readonly (readonly TilePoint[])[];
  /** The same as it is drawn, with its bends' curves. */
  paths: readonly RoadPath[];
  /** And as the tile's cells and what keeps off its carriageway follow it. */
  rounded: readonly (readonly TilePoint[])[];
};

/** A feature and its geometry, in units of `EXTENT`. */
type TileFeature = { feature: TileFeatureLike; rings: readonly TilePoint[][] };

/** Whose grounds have speed humps in the streets beside them. */
const SCHOOLS: ReadonlySet<string> = new Set(['amenity=school', 'amenity=kindergarten']);

/** Which paved streets have speed humps, if any: no alley, main street or street of the past. */
function humpStreet({ kind, past }: TileFeature['feature']['properties']): HumpStreet | undefined {
  if (past) return undefined;
  return kind === 'highway=residential' || kind === 'highway=living_street'
    ? 'homes'
    : kind === 'highway=unclassified' || kind === 'highway=tertiary'
      ? 'through'
      : undefined;
}

/** Whether it is one of the city's buildings that stand on the ground. */
const stands = ({ type, properties: p }: TileFeatureLike) =>
  type === 3 &&
  isBuilding(String(p.class)) &&
  Number(p.height) > 0 &&
  p.region !== true &&
  p.detail_overhead !== true;
const standing = (features: readonly TileFeature[]) =>
  features.filter(({ feature }) => stands(feature)).map(({ rings }) => rings);

/** How many of a city's trees are old giants, and up to which share of these each look goes, in their order. */
export type OldTreesHere = { share: number; kinds: readonly { look: OldTreeLook; to: number }[] };
/** What a tile's layers have, by layer, in its own units; or only those `of` them. */
const featuresOf = (
  layers: Record<string, TileLayerLike>,
  of?: (feature: TileFeatureLike) => boolean,
) =>
  new Map(
    Object.entries(layers)
      .filter(([name]) => !['seasons', 'utilities'].includes(name) && !skippedLayers.has(name))
      .map(([name, layer]): [string, TileFeature[]] => {
        const scale = EXTENT / layer.extent;
        return [
          name,
          Array.from({ length: layer.length }, (_, f) => layer.feature(f))
            .filter((feature) => !of || of(feature))
            .map((feature) => {
              const rings = feature
                .loadGeometry()
                .map((ring) => ring.map((p) => ({ x: p.x * scale, y: p.y * scale })));
              return { feature, rings };
            }),
        ];
      }),
  );
/** A tree that has grown old: its look, its crown's radius in tile units, and its height, m. */
type Old = { variant: OldTreeLook; radius: number; high: number };
/** Those of a tile, by their features. What the map or a curator says more of stays as it is. */
function oldTreesIn(
  features: readonly TileFeature[],
  old: OldTreesHere,
  tile: TileAddress,
  unitMeters: number,
  today: readonly TileFeature[] = features,
): Map<TileFeatureLike, Old> {
  const trees = features.filter(
    ({ feature: { type, properties: p }, rings }) =>
      type === 1 &&
      p.class === 'tree' &&
      p.region !== true &&
      p.landmark !== true &&
      p.past === undefined &&
      Number(p.crown) > 0 &&
      (p.variant === undefined || p.variant === 'broadleaved') &&
      rings.length === 1 &&
      rings[0]!.length === 1,
  );
  const giants = giantsAmong(
    trees.map(({ rings }) => rings[0]![0]!),
    standing(today),
    { share: old.share, kinds: old.kinds.map(({ to }) => to) },
    tile,
    unitMeters,
  );
  return new Map(
    giants.map(({ index, kind, radius, high }) => [
      trees[index]!.feature,
      { variant: old.kinds[kind]!.look, radius, high },
    ]),
  );
}

/** What the worker plants besides the bamboo: along which share of the creeks' banks, and by the parts of the city. */
export type Planting = {
  creeks?: number;
  places?: TreePlaces;
  /** What neither its trees and bamboo nor the trees that a satellite saw may hide. */
  hoardings?: readonly Hoarding[];
};
/** How the ids begin of the trees that a satellite saw (packages/data), and nobody mapped. */
const SEEN_TREE = 'canopy:';
/** What the bands along the creeks are to whoever points at them. */
const CREEK_TREES = 'creek-trees';
/** The streets that a city's highways are, for what grows along them. */
const HIGHWAY = /^highway=(trunk|primary|secondary)$/;

/** The layer of what no tile has: the bamboo along the rivers, and trees along its streets and in its yards. */
const PLANTED = 'planted';
/** Where nobody would let bamboo grow, besides under a roof. */
const KEPT: ReadonlySet<string> = new Set(['paving', 'parking', 'pitch', 'pool', 'playground']);
/** The bamboo along a tile's rivers, as trees that it might have had. */
function bamboosIn(
  features: readonly TileFeature[],
  share: number,
  tile: TileAddress,
  unitMeters: number,
  hoardings: readonly Hoarding[] = [],
): TileFeature[] {
  const city = features.filter(({ feature }) => feature.properties.region !== true);
  const of = (is: (className: string, type: number) => boolean) =>
    city.filter(({ feature }) => is(String(feature.properties.class), feature.type));
  const halfOf = ({ feature }: TileFeature) => Number(feature.properties.width ?? 0) / 2;
  const lines = of((className, type) => type === 2 && className === 'water_river');
  const wet = of((className, type) => type === 3 && className.startsWith('water_')).map(
    ({ rings }) => rings,
  );
  const rivers = wet.filter((rings) =>
    lines.some((line) => line.rings.some((points) => points.some((p) => insidePolygon(rings, p)))),
  );
  const { house, street } = CLUMPS;
  const clumps = bankClumps(
    rivers.flat().map((line) => ({ line, half: 0 })),
    {
      wet,
      taken: of((className, type) => type === 3 && KEPT.has(className)).map(({ rings }) => rings),
      blocks: [
        ...standing(features).flatMap((rings) =>
          rings.map((line) => ({ line, keeps: house, half: 0 })),
        ),
        ...of((className, type) => type === 2 && /^(road|rail)/.test(className)).flatMap((one) =>
          one.rings.map((line) => ({ line, keeps: street, half: halfOf(one) / unitMeters })),
        ),
      ],
    },
    share,
    tile,
    unitMeters,
  );
  const hides = hidesOf(hoardings, tile);
  const seen = clumps.filter((clump) => !hides(clump, clump.radius));
  return seen.map(({ x, y, radius, high }) => {
    const properties = {
      id: `bamboo:${tile.x * EXTENT + Math.round(x)}/${tile.y * EXTENT + Math.round(y)}`,
      class: 'tree',
      variant: 'bamboo',
      crown: 2 * radius * unitMeters,
      height: high,
    };
    const rings = [[{ x, y }]];
    return { feature: { type: 1, properties, loadGeometry: () => rings }, rings };
  });
}

const isOf = ({ feature }: TileFeature, type: number, is: (className: string) => boolean) =>
  feature.type === type && is(String(feature.properties.class)) && !feature.properties.region;
const streetsOf = (
  features: readonly TileFeature[],
  unitMeters: number,
  is: (one: TileFeature) => boolean,
) =>
  features.flatMap((one) => {
    const { width } = one.feature.properties;
    const half = (Number(width) || DEFAULT_ROAD_WIDTH_M) / 2 / unitMeters;
    return is(one) ? one.rings.map((line) => ({ line, half })) : [];
  });
/** A road that isn't open yet, or ground that is fenced off (raster/grounds.ts): nobody of the city is on it. */
const isClosed = (one: TileFeature) => one.feature.properties.closed === true;
const isHighway = (one: TileFeature) =>
  one.feature.type === 2 && HIGHWAY.test(String(one.feature.properties.kind));

/** Which of the parts of a city that have trees of their own a place in a tile is in. */
function placesIn(
  features: readonly TileFeature[],
  places: TreePlaces,
  quarterOn: (p: TilePoint) => Quarter,
  unitMeters: number,
): (p: TilePoint) => TreePlace | undefined {
  const onVerge = vergeOf(streetsOf(features, unitMeters, isHighway), unitMeters);
  return (p) => {
    const quarter = quarterOn(p);
    if (quarter === 'center') return undefined;
    if (places.highway && onVerge(p)) return 'highway';
    const place = quarter === 'estate' ? 'estate' : quarter === 'country' ? undefined : 'yard';
    return place && places[place] && place;
  };
}

/** The trees along a tile's streets and in its yards, as trees that it might have had. */
function streetTreesIn(
  features: readonly TileFeature[],
  /** The bamboo planted before them. */
  bamboos: readonly TileFeature[],
  giants: ReturnType<typeof oldTreesIn> | undefined,
  { places = {}, hoardings }: Planting,
  placeAt: (p: TilePoint) => TreePlace | undefined,
  near: NearBuildings,
  tile: TileAddress,
  unitMeters: number,
): TileFeature[] {
  const rings = (type: number, is: (className: string) => boolean) =>
    features.filter((one) => isOf(one, type, is)).map((one) => one.rings);
  const trees = [...features, ...bamboos]
    .filter((one) => [1, 2].some((type) => isOf(one, type, (name) => name === 'tree')))
    .flatMap(({ feature, rings }) => {
      const own = Number(feature.properties.crown ?? 0) / 2 / unitMeters;
      const radius = giants?.get(feature)?.radius ?? own;
      const at = feature.type === 1 ? rings.flat() : rings.flatMap((line) => pointsAlong(line, 2 * own)); // prettier-ignore
      return at.map(({ x, y }) => ({ x, y, radius }));
    });
  const planted = streetTrees(
    {
      highways: streetsOf(features, unitMeters, isHighway),
      streets: streetsOf(features, unitMeters, (one) => !isClosed(one) && isOf(one, 2, (name) => name === 'road_minor')), // prettier-ignore
    },
    {
      ways: streetsOf(features, unitMeters, (one) => isOf(one, 2, (name) => /^(road|rail)/.test(name))), // prettier-ignore
      creeks: rings(2, (name) => name === 'water_stream' || name === 'water_river').flat(),
      taken: rings(3, (name) => KEPT.has(name) || name === 'trees' || name.startsWith('water_')),
      houses: standing(features),
      near,
      trees,
      hoardings,
    },
    places,
    placeAt,
    (hash, p) => plantedSeed(hash, tile, p),
    tile,
  );
  return planted.map(({ x, y, radius, high, seed }) => {
    const properties = {
      id: `street-tree:${tile.x * EXTENT + Math.round(x)}/${tile.y * EXTENT + Math.round(y)}`,
      class: 'tree',
      crown: 2 * radius * unitMeters,
      height: high,
      seed,
    };
    const rings = [[{ x, y }]];
    return { feature: { type: 1, properties, loadGeometry: () => rings }, rings };
  });
}

/** Where it is quiet in a tile (raster/shore-trees.ts). */
const quietIn = (features: readonly TileFeature[], unitMeters: number) =>
  quietPlaces(
    standing(features)
      .map(([outer]) => ringCentroid(outer!))
      .filter(({ x, y }) => x >= 0 && y >= 0 && x < EXTENT && y < EXTENT),
    features.flatMap(({ feature: { type, properties: p }, rings }) =>
      type === 2 && String(p.class).startsWith('road_') && p.region !== true ? rings : [],
    ),
    unitMeters,
    EXTENT,
  );

/**
 * A tile's streets, by feature: all of them at once, as each is drawn by how it meets the others.
 * The region's are apart, as they are drawn under the city's.
 */
function tileRoads(
  features: readonly TileFeature[],
  buildings: NearBuildings,
  unitMeters: number,
): Map<TileFeatureLike, TileRoad> {
  const out = new Map<TileFeatureLike, TileRoad>();
  const room = roomBeside(buildings, unitMeters);
  for (const region of [false, true]) {
    const roads = features.filter(
      ({ feature: { type, properties: p } }) =>
        type === 2 &&
        roadClasses.has(String(p.class)) &&
        (p.region === true) === region &&
        (region || !p.detail_route),
    );
    const lines = restoreJoints(roads.flatMap(({ rings }) => rings));
    const widths = roads.flatMap(({ feature, rings }) =>
      rings.map(() => Number(feature.properties.width) || DEFAULT_ROAD_WIDTH_M),
    );
    const paths = bendRoads(lines.map(distinct), unitMeters, (curve, sharing) =>
      room(curve, Math.max(...sharing.map((line) => widths[line]!))),
    );
    let next = 0;
    for (const { feature, rings } of roads) {
      const mine = paths.slice(next, next + rings.length);
      out.set(feature, {
        lines: lines.slice(next, (next += rings.length)),
        paths: mine,
        rounded: mine.map((path) => roundLine(path, unitMeters, ROAD_ROUNDING).points),
      });
    }
  }
  return out;
}

/** Which tile is being built; the worker passes it for real-world sizes and positions. */
export type TileAddress = { z: number; x: number; y: number };

/**
 * Add a road segment as a strip `2 Ã— half` units wide, extended by `half` past each end so
 * consecutive segments overlap into square joins.
 */
function addStrip(
  fills: Builder,
  a: TilePoint,
  b: TilePoint,
  half: number,
  vertex: (p: TilePoint) => void,
) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) return;
  const [dx, dy] = [((b.x - a.x) / length) * half, ((b.y - a.y) / length) * half];
  const base = fills.count;
  for (const p of [
    { x: a.x - dx - dy, y: a.y - dy + dx },
    { x: a.x - dx + dy, y: a.y - dy - dx },
    { x: b.x + dx + dy, y: b.y + dy - dx },
    { x: b.x + dx - dy, y: b.y + dy + dx },
  ]) {
    vertex(p);
  }
  fills.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** Add a polygon every point of which its first one sees. */
function addFan(fills: Builder, points: readonly TilePoint[], vertex: (p: TilePoint) => void) {
  const base = fills.count;
  points.forEach(vertex);
  for (let i = 2; i < points.length; i++) fills.indices.push(base, base + i - 1, base + i);
}

/**
 * A band along a line, from `inner` to `outer` to its left: a convex quad per segment, mitred
 * where it bends. It runs `past` its two ends, and as far past a corner too sharp for that.
 */
function sideBand(
  line: readonly TilePoint[],
  [inner, outer]: readonly [number, number],
  past = 0,
): TilePoint[][] {
  const ways = line.slice(1).map((b, i) => {
    const a = line[i]!,
      length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length, length };
  });
  type Way = (typeof ways)[number];
  /** Where the band's edges are at an end of a segment, which carries on there as `next`. */
  const edges = (p: TilePoint, way: Way, next: Way | undefined, sign: number) => {
    const dot = next ? way.x * next.x + way.y * next.y : -1;
    const turn = Math.sqrt((1 - dot) / (1 + dot));
    const reach = 2 * turn * Math.max(Math.abs(inner), Math.abs(outer));
    const miter =
      next && dot > -0.5 && reach <= Math.min(way.length, next.length)
        ? { x: (way.y + next.y) / (1 + dot), y: -(way.x + next.x) / (1 + dot) }
        : undefined;
    return [inner, outer].map((across) =>
      miter
        ? { x: p.x + miter.x * across, y: p.y + miter.y * across }
        : {
            x: p.x + way.x * past * sign + way.y * across,
            y: p.y + way.y * past * sign - way.x * across,
          },
    );
  };
  return ways.map((way, i) => [
    ...edges(line[i]!, way, ways[i - 1], -1),
    ...edges(line[i + 1]!, way, ways[i + 1], 1).reverse(),
  ]);
}

/** A house in the fields is no higher than this, m: what is may be a mill or a school. */
const COTTAGE_M = 7;

/** Exact dimensions; marking quads must not inherit road strips' extended caps. */
function addMarkingQuad(
  fills: Builder,
  p: TilePoint,
  bearing: number,
  length: number,
  width: number,
  vertex: (p: TilePoint) => void,
) {
  const theta = (bearing * Math.PI) / 180,
    dx = Math.sin(theta),
    dy = -Math.cos(theta);
  const base = fills.count;
  for (const [along, across] of [
    [-length / 2, -width / 2],
    [-length / 2, width / 2],
    [length / 2, width / 2],
    [length / 2, -width / 2],
  ])
    vertex({ x: p.x + dx * along! - dy * across!, y: p.y + dy * along! + dx * across! });
  fills.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Convert a tile's layers into fill triangles, line segments, and points.
 * - Polygons are triangulated with earcut.
 * - Lines are segments, plus a point at each vertex, so short segments still claim a cell.
 * - Buildings also get a point at their center, so small ones still claim a cell.
 * - Religious, school, and market features, and curated landmarks, get a marker point.
 * - Road strips and roof ridges, which only show zoomed far in, are left out of tiles too coarse
 *   to be drawn there (below the archive's `maxZoom`, or its parent, which stands in while a
 *   tile loads).
 */
export function buildTileGeometry(
  layers: Readonly<Record<string, TileLayerLike>>,
  registry: IdRegistry,
  tile?: TileAddress,
  maxZoom?: number,
  fireworks = true,
  folklore = false,
  harvest = false,
  /** Whether the city's rivers fall and rise (`climate.rivers`): without it they are any water. */
  risingRivers = false,
  /** Whether its lawns are told apart, for whatever has to keep off them. */
  lawns = false,
  /** Whether cars come and go at the city's parking lots (`life.parking`): what they need to know. */
  parking = false,
  /** The share of its rivers' banks that has bamboo (raster/bank-trees.ts). */
  bamboo = 0,
  /** Whether speed humps are placed by rule (life/hump-sites.ts). */
  humps = false,
  /** The features that are dirt roads (`streets.unpaved`), if the city's pack has any. */
  unpaved?: ReadonlySet<string>,
  /**
   * What kind of place each part of the city is, if it says so: how its roofs look goes by it. False
   * in a past year, whose roofs keep to what is known of them.
   */
  quarters?: Quarters | false,
  /** Which of its trees have grown old and huge (raster/old-trees.ts), if any. */
  old?: OldTreesHere,
  /**
   * The tile as it is today, where `layers` are of a year not long ago: its houses say which trees have
   * room to be old, so that none is large in one year and small in the next.
   */
  today?: Record<string, TileLayerLike>,
  /** Whether lone lamps stand where no streetlights do (raster/lone-lamps.ts): nobody knows of any in the past. */
  loneLamps = true,
  /** Whether it has empty lots and empty houses (`climate.overgrowth`), where its quarters are known. */
  overgrowth = false,
  /** What it plants that no map has, besides the bamboo. */
  planting: Planting = {},
  /** The streets of concrete (`streets.concrete`), if the city's pack has any. */
  concrete?: ReadonlySet<string>,
  /** What color its roofs are, where they have been measured. */
  roofColors?: RoofColors,
  /** Its promenades (`streets.promenades`), if it has any: from one pair of lanterns to the next, m. */
  promenades?: ReadonlyMap<string, number>,
): TileGeometry {
  const unitMeters = tile ? metersPerUnit(tile) : undefined;
  const folkloreSidecars = folklore && !!tile && tile.z >= LIFE_TILE_MIN_ZOOM;
  // Palay dries beside farmland, so a city that grows rice needs those footprints without folklore.
  const harvestSidecars = harvest && !!tile && tile.z >= LIFE_TILE_MIN_ZOOM;
  // A city with construction sites keeps them off its lawns, whether or not it has folklore.
  const lawnSidecars = lawns && !!tile && tile.z >= LIFE_TILE_MIN_ZOOM;
  const finest = !!tile && tile.z === maxZoom;
  const drawnAt = (zoom: number) =>
    !tile || maxZoom === undefined || tile.z >= Math.min(zoom, maxZoom) - 1;
  const strips = drawnAt(ROAD_AREA_ZOOM);
  const ridges = drawnAt(ROOF_ZOOM);
  const ribbons = drawnAt(ROAD_RIBBON_ZOOM);
  const ground = () => ({
    fills: new Builder(),
    lines: new Builder(),
    points: new Builder(),
    roads: new RoadBuilder(),
    crossings: [] as Crossing[],
  });
  /** What a tile's ways may cross on a bridge, and what the cells of its decks carry: flags and id. */
  const waters: (readonly (readonly TilePoint[])[])[] = [];
  const creeks: Creek[] = [];
  const deckCells: [number, number][] = [];
  /** Where drives may go from, and to. */
  const houses: House[] = [];
  const fronts: DriveStreet[] = [];
  /** What each street's cells carry: class, flags and feature id. */
  const roadCells: [number, number, number][] = [];
  /** The dirt ones, and of these the farm tracks, which are streets only in how they are drawn. */
  const dirtRoads: DirtRoad[] = [];
  const tracks: { line: TilePoint[]; width: number; tag: number }[] = [];
  const main = ground();
  const regional = ground();
  const crowns = new Builder();
  const crownSurface: number[] = [];
  const trees: TreeRecord[] = [];
  const walls: number[] = [];
  const homes: number[] = [];
  const raised: RaisedRecord[] = [];
  /** The gates that are only a point, by their own numbers. */
  const gates: { at: TilePoint; own: number }[] = [];
  const glow = unitMeters ? new GlowBuilder(tile!.z, unitMeters) : undefined;
  let woods = false;
  const shores: Shore[] = [];
  const groves: TilePoint[][][] = [];
  const labels: TileLabel[] = [];
  const life = new LifeBuilder();
  life.peddlerStreet();
  if (parking) life.serviceStreet();
  // Append new walking lines after the original lines to retain their stable indices/seeds.
  const walkingLines: { points: TilePoint[]; width: number; id: number }[] = [];
  const inTileAt = (p: TilePoint) => p.x >= 0 && p.x < EXTENT && p.y >= 0 && p.y < EXTENT;
  const litLines: LitLine[] = [];
  /** Where a lone lamp may stand (raster/lone-lamps.ts). */
  const lanes: Lane[] = [];
  const strolled: Promenade[] = [];
  const cottages: Cottage[] = [];
  const fields: TilePoint[][][] = [];
  const utilities: UtilityRecord[] = [];
  const rawSeasonal: string[] = [];
  const residential: ResidentialSite[] = [];
  const compactRoofs: ResidentialSite[] = [];
  const residentialStreets: TilePoint[][] = [];
  /** The streets that may have speed humps, by their lines' ids, and the schools. */
  const humpStreets = new Map<number, HumpStreet>();
  const schools: TilePoint[][] = [];
  // Burial rows repeat one parent descriptor thousands of times. Keep this cache
  // local to a decode, including failed parses, so archives cannot grow it forever.
  const selections = new Map<string, ReturnType<typeof parseDetailSelection>>();

  // Read before anything is built: how a street is drawn depends on the others and the buildings.
  const read = featuresOf(layers);
  if (parking && finest && unitMeters) {
    const all = [...read.values()].flat();
    for (const own of read.values()) own.push(...lotAisles(own, all, unitMeters));
  }
  if (tile && unitMeters && planting.hoardings?.length) {
    // What a satellite took for a tree right by a billboard may be the billboard, which a height map can't tell.
    const hides = hidesOf(planting.hoardings, tile);
    const isTree = ({ feature: { type, properties: p }, rings }: TileFeature) =>
      type === 1 &&
      p.class === 'tree' &&
      String(p.id).startsWith(SEEN_TREE) &&
      rings.flat().some((at) => hides(at, Number(p.crown ?? 0) / 2 / unitMeters));
    for (const [name, own] of read)
      read.set(
        name,
        own.filter((one) => !isTree(one)),
      );
  }
  const features = [...read.values()].flat();
  const buildings = unitMeters ? buildingsNear(standing(features), unitMeters) : undefined;
  const streets = buildings && tileRoads(features, buildings, unitMeters!);
  const runs = tile && nameRuns(features, NAME_BENDS / unitMeters!);
  /** The grounds of its schools: their wings' walks are on the side of the yard. */
  const campuses = (tile && quarters !== false ? features : []).flatMap(({ feature, rings }) =>
    feature.type === 3 &&
    feature.properties.class === 'building_school' &&
    !feature.properties.height
      ? classifyRings(rings).map(([ground]) => ({
          ground: ground!,
          yard: ringCentroid(ground!),
          seed: hashString(String(feature.properties.id)),
        }))
      : [],
  );
  const campusOf = (at: TilePoint) => campuses.find(({ ground }) => insidePolygon([ground], at));
  const riverLines = features.flatMap(({ feature, rings }) =>
    feature.type === 2 && feature.properties.class === 'water_river' ? rings : [],
  );
  /** The waters that are theirs (raster/banks.ts `isRiver`). */
  const riverAreas = (risingRivers ? features : []).flatMap(({ feature, rings }) =>
    feature.type === 3 &&
    feature.properties.class === 'water_area' &&
    feature.properties.region !== true
      ? classifyRings(rings).filter((polygon) =>
          isRiver(polygon, feature.properties.kind, riverLines),
        )
      : [],
  );
  const rivers: River[] = [];
  let brooks = false;

  const bamboos = finest && bamboo > 0 && unitMeters;
  const giants =
    finest && old && unitMeters
      ? oldTreesIn(
          features,
          old,
          tile,
          unitMeters,
          today && [...featuresOf(today, stands).values()].flat(),
        )
      : undefined;
  /** What kind of quarter a place in this tile is in. */
  const quarterOn = (p: TilePoint) => quarters ? quarterAt(quarters, ...tileToLngLat(tile!, p)) : ANYWHERE; // prettier-ignore
  const placeAt =
    finest && unitMeters && planting.places && quarters
      ? placesIn(features, planting.places, (p) => quarterOn(p).quarter, unitMeters)
      : undefined;
  const culms = bamboos ? bamboosIn(features, bamboo, tile, unitMeters, planting.hoardings) : [];
  const street = placeAt ? streetTreesIn(features, culms, giants, planting, placeAt, buildings!, tile!, unitMeters!) : []; // prettier-ignore
  read.set(PLANTED, [...culms, ...street]);

  for (const name of [...Object.keys(layers), PLANTED]) {
    const layer = layers[name];
    if (name === 'seasons') {
      if (layer && finest)
        for (let i = 0; i < layer.length; i++) {
          const raw = layer.feature(i).properties.seasonal;
          if (typeof raw === 'string') rawSeasonal.push(raw);
        }
      continue;
    }
    if (name === 'utilities') {
      if (layer && finest)
        for (let i = 0; i < layer.length; i++) {
          const record = parseUtilityRecord(layer.feature(i).properties.utility);
          if (record) utilities.push(record);
        }
      continue;
    }
    if (skippedLayers.has(name)) continue;
    for (const [f, { feature, rings }] of read.get(name)!.entries()) {
      const className = String(feature.properties.class ?? '');
      const cls = classId(cellClassName(className, feature.properties.kind));
      if (cls === 0) continue;
      const isRegion = feature.properties.region === true;
      if (className === 'trees' || className === 'shrubs') woods = true;
      const { fills, lines, points, roads, crossings } = isRegion ? regional : main;
      const featureId = String(feature.properties.id ?? `${name}/${f}`);
      const vendorRestricted =
        feature.properties.vendor_restricted === true || vendorAccessRestricted(feature.properties);
      let burialHash: number | undefined;
      // A site's building or monument may be in another tile on a cold direct-URL load.
      // Register its real metadata without assigning its id to the surface's outline.
      const descriptor = feature.properties.detail_selection;
      if (typeof descriptor === 'string' && !selections.has(descriptor))
        selections.set(descriptor, parseDetailSelection(descriptor));
      const selection = typeof descriptor === 'string' ? selections.get(descriptor) : undefined;
      if (selection && selection.id === feature.properties.detail_parent)
        registry.index(selection.id, () => selection);
      const id = registry.index(featureId, () =>
        featureInfo(featureId, className, feature.properties),
      );
      const giant = giants?.get(feature);
      const rawHeight = giant?.high ?? Number(feature.properties.height ?? 0);
      const height = Number.isFinite(rawHeight)
        ? Math.max(rawHeight > 0 ? 1 : 0, Math.min(255, Math.round(rawHeight)))
        : 0;
      const landmark = feature.properties.landmark === true;
      const { name: featureName, label_lng: lng, label_lat: lat } = feature.properties;
      // Labels draw the name in the characters the label atlas has (the panel keeps the name).
      const text = typeof featureName === 'string' ? labelText(featureName) : featureName;

      // Place names are only labels: a point per place, never drawn as cells.
      if (className === 'place_label') {
        const point = feature.type === 1 ? rings[0]?.[0] : undefined;
        if (typeof text === 'string' && point && tile) {
          const [plng, plat] = tileToLngLat(tile, point);
          const { place, subdivision_label: subdivisionLabel } = feature.properties;
          labels.push({
            id,
            text,
            rank: placeRank(place, subdivisionLabel),
            lng: plng,
            lat: plat,
            band: featureZoomBand('place_label', {
              place: typeof place === 'string' ? place : undefined,
              subdivision_label: subdivisionLabel === true,
            }),
          });
        }
        continue;
      }

      const curated =
        landmark || feature.properties.past_label === true
          ? { rank: LabelRank.landmark, band: LANDMARK_LABEL_BAND }
          : className === 'monument'
            ? { rank: LabelRank.monument, band: MONUMENT_LABEL_BAND }
            : undefined;
      if (
        curated &&
        typeof text === 'string' &&
        typeof lng === 'number' &&
        typeof lat === 'number'
      ) {
        labels.push({ id, text, lng, lat, ...curated });
      }
      let flags = landmark ? Flags.landmark : 0;
      const frontage = FRONTAGE_KINDS.indexOf(feature.properties.frontage as FrontageKind);
      if (frontage >= 0 && isBuilding(className))
        flags |=
          Flags.frontage |
          (frontage & 1 ? Flags.frontageLow : 0) |
          (frontage & 2 ? Flags.frontageHigh : 0);
      if (feature.properties.wild === true) flags |= Flags.wild;
      const variant = variantCode(className, giant?.variant ?? feature.properties.variant);
      const { shop_lng, shop_lat, shop_radius_m } = feature.properties;
      const shopPosition =
        tile &&
        typeof shop_lng === 'number' &&
        typeof shop_lat === 'number' &&
        Number.isFinite(shop_lng) &&
        Number.isFinite(shop_lat) &&
        typeof shop_radius_m === 'number' &&
        Number.isFinite(shop_radius_m) &&
        shop_radius_m > 0
          ? lngLatToTile(tile, shop_lng, shop_lat)
          : undefined;
      const addShop = (fallback: TilePoint, radius: number, commerce = true, box?: WallBox) => {
        const p = shopPosition ?? fallback;
        if (commerce) life.commerceAt(p, featureId);
        life.shop(
          p,
          shopPosition && unitMeters ? Number(shop_radius_m) / unitMeters : radius,
          featureId,
          feature.properties.kind === EARLY_SHOP_KIND,
          box,
        );
      };
      const width = Number(feature.properties.width ?? 0);
      const marker = markerFor[className as keyof typeof markerFor];
      const place = isRegion ? undefined : placeFor(className, variant);
      const siteKind = LIFE_SITE_KINDS.indexOf(
        feature.properties.life_site as (typeof LIFE_SITE_KINDS)[number],
      );
      if (
        !isRegion &&
        tile &&
        siteKind >= 0 &&
        typeof feature.properties.life_lng === 'number' &&
        typeof feature.properties.life_lat === 'number'
      ) {
        const p = lngLatToTile(tile, feature.properties.life_lng, feature.properties.life_lat);
        life.site(
          p,
          siteKind,
          Number(feature.properties.life_modes ?? 0),
          !!feature.properties.life_covered,
        );
      }

      // What the id buffer holds; everything off the GPU keeps the plain index.
      const painted =
        PAINTED_CLASSES.has(cellClassName(className, feature.properties.kind)) && height > 0;
      const { past } = feature.properties;
      const meshId = past
        ? isBuilding(className)
          ? pastId(id, featureId, painted, feature.properties)
          : id
        : painted
          ? paintedId(id, featureId)
          : id;
      const addPoint = (p: TilePoint, klass: number) =>
        points.vertex(p.x, p.y, klass, height, flags, meshId, variant);
      const addMarkers = (p: TilePoint, cross = true) => {
        if (marker && (cross || marker !== 'marker_religious')) addPoint(p, classId(marker));
        // Only curated landmarks and heritage sites draw the ◆ (pipeline `notable`); records that
        // just carry site details keep their own class marker, if any.
        if (landmark && feature.properties.notable === true)
          addPoint(
            p,
            classId(feature.properties.heritage === true ? 'marker_heritage' : 'marker_landmark'),
          );
      };
      // A tree's crown, sized by the pipeline's `crown` diameter in meters. Its trunk's own cell
      // is the `tree` point.
      const crown = Number(feature.properties.crown ?? 0);
      // A tree is shaped by its id (and its place along a tree row) and a roof by its building's,
      // so they are the same in every tile that holds them.
      const ownSeed = hashString(featureId);
      const addCrown = (p: TilePoint, index = 0) => {
        if (!unitMeters || !(crown > 0)) return;
        const treeSeed = ownSeed + Math.imul(index, 0x9e3779b9);
        const crownRadius = giant?.radius ?? crown / 2 / unitMeters;
        const place = placeAt?.(p);
        const chosen = plantedSeed(treeSeed >>> 0, tile!, p);
        const planted =
          Number(feature.properties.seed) ||
          (place ? placedSeed(chosen, planting.places![place]!, false) : chosen);
        trees.push([p.x, p.y, crownRadius, height, planted, variant]);
        const ring = crownRing(p, crownRadius, treeSeed).slice(0, -1);
        const reaches = ring.map((q) => Math.hypot(q.x - p.x, q.y - p.y));
        // A conservative swept crown envelope: branches lean and flutter in any wind direction. An old
        // giant is high enough to park under, but for what its own trunk takes.
        // The flutter bound follows swayOffset, including its wake term, independently of cells.
        // Under one the worker has planted by a street too: the map has cars there, and no tree.
        const swept =
          (feature.properties.seed
            ? 1 / unitMeters
            : giant
              ? crown / 2 / unitMeters
              : Math.max(...reaches)) * CROWN_SWEEP_FACTOR;
        life.area('parking-exclusion', [
          CROWN_CIRCLE.map((q) => ({ x: p.x + q.x * swept, y: p.y + q.y * swept })),
        ]);
        const crownCls = classId('tree_crown' satisfies RenderClass);
        // One tint per tree, the same in every tile (glyphs/select.ts CROWN_LIGHT).
        const own = crownTree((treeSeed >>> 0) % CROWN_LIGHT.tints.length, planted, variant);
        // A fan around the trunk, which gives lighting an interior, rather than interpolating only
        // between rim vertices: its surface is 0 at its center, 1 around its rim.
        const first = crowns.count;
        crowns.vertex(p.x, p.y, crownCls, height, flags, id, variant);
        crownSurface.push(0, 0, 0, own);
        for (let i = 0; i < CROWN_CELL_SIDES; i++) {
          const [q, reach] = [ring[2 * i]!, reaches[2 * i]!];
          crowns.vertex(q.x, q.y, crownCls, height, flags, id, variant, reach);
          crownSurface.push((q.x - p.x) / reach, (q.y - p.y) / reach, 0, own);
          crowns.indices.push(first, first + 1 + i, first + 1 + ((i + 1) % CROWN_CELL_SIDES));
        }
      };
      const isTree = className === 'tree' && !isRegion;
      // A gas station's ground is concrete all round its canopy, and a part of it.
      const addForecourt = (ring: readonly TilePoint[]) => {
        const first = fills.count;
        for (const { x, y } of ring) fills.vertex(x, y, classId('paving'), 0, flags, id, PavingVariant.concrete); // prettier-ignore
        fills.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
      };

      if (
        finest &&
        !isRegion &&
        SHORES.has(className) &&
        feature.type !== 1 &&
        feature.properties.kind !== GroundKind.pool
      )
        for (const line of rings)
          shores.push(
            feature.type === 2 ? { line, half: width / 2 } : { line, half: 0, area: rings },
          );

      if (!isRegion && feature.properties.detail_route) {
        if (vendorRestricted) life.restrictVendors(id);
        for (const line of rings) life.line(line, LifeLine.path, width, id);
        continue;
      }

      const barrier = className === 'barrier' && finest && !isRegion ? barrierKind(feature.properties.variant, feature.properties.kind) : undefined; // prettier-ignore
      const own24 = ownSeed & 0xffffff;
      if (feature.type === 1) {
        if (barrier === Raised.gate)
          for (const at of rings.flat()) if (inTileAt(at)) gates.push({ at, own: own24 });
        for (const ring of rings) {
          for (const p of ring) {
            if (
              !isRegion &&
              className === 'furniture' &&
              variant === 3 &&
              feature.properties.flag === 'PH'
            ) {
              life.flagpole(p, 1);
            }
            if (className === 'furniture' && variant === 14 && unitMeters && tile) {
              if (!isRegion && inTileAt(p)) {
                const heads = Math.max(1, Math.min(4, Number(feature.properties.lamp_heads ?? 1)));
                const reach = Number(feature.properties.lamp_reach ?? 0.7) / unitMeters;
                const worldScale = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
                const seed =
                  (placeSeed(
                    (tile.x * EXTENT + p.x) * worldScale,
                    (tile.y * EXTENT + p.y) * worldScale,
                  ) >>>
                    8) &
                  31;
                for (let h = 0; h < heads; h++) {
                  const angle =
                    ((Number(feature.properties.lamp_bearing ?? 0) + (h * 360) / heads) * Math.PI) /
                    180;
                  const x = p.x + Math.sin(angle) * reach,
                    y = p.y - Math.cos(angle) * reach;
                  life.addLamps(
                    [p.x, p.y, LampState.working, seed, x, y, p.x, p.y],
                    true,
                    feature.properties.lamp_style === 'lantern' ? 'lantern' : 'streetlight',
                  );
                }
              }
              continue;
            }
            if (className === 'furniture' && (variant === 12 || variant === 13)) {
              if (strips && unitMeters && !isRegion) {
                const stop = variant === 12;
                const bearing = Number(
                  feature.properties[stop ? 'stop_bearing' : 'arrow_bearing'] ?? 0,
                );
                const road = classId(
                  String(feature.properties[stop ? 'stop_road' : 'arrow_road'] ?? 'road_minor'),
                );
                const width = Number(feature.properties[stop ? 'stop_width' : 'arrow_width'] ?? 3);
                roads.mark({
                  shape: stop ? RoadShape.stop : RoadShape.arrow,
                  at: p,
                  bearing,
                  width,
                });
                addMarkingQuad(
                  fills,
                  p,
                  bearing,
                  (stop ? 0.5 : 3) / unitMeters,
                  width / unitMeters,
                  (q) =>
                    fills.vertex(
                      q.x,
                      q.y,
                      road,
                      0,
                      Flags.corridor | Flags.crossing,
                      id,
                      markingByte(stop ? Marking.stop : Marking.arrow, bearing),
                    ),
                );
              }
              continue;
            }
            if (className === 'furniture' && variant === 7) {
              const controller = decodeCrossingController(feature.properties);
              if (unitMeters && !isRegion) {
                const theta = (Number(feature.properties.crossing_bearing ?? 0) * Math.PI) / 180;
                const halfWidth = Number(feature.properties.crossing_width ?? 6) / 2 / unitMeters;
                const along = 1.5 / unitMeters;
                if (controller) {
                  life.controlledCrossing({
                    id: featureId,
                    controller,
                    anchor: p,
                    bearing: Number(feature.properties.crossing_bearing ?? 0),
                    width: Number(feature.properties.crossing_width ?? 6),
                    lineId: hashString(`${featureId}/crossing`),
                  });
                  const signal = decodeCrossingSignal(feature.properties, controller);
                  if (signal && tile)
                    life.signal(
                      lngLatToTile(tile, ...signal.at),
                      signal.radius,
                      signal.a,
                      signal.b,
                      signal.mapped,
                      signal.layout,
                      { id: signal.id, seed: signal.seed, stops: signal.stops, fallback: true },
                    );
                }
                const a = { x: p.x - Math.sin(theta) * along, y: p.y + Math.cos(theta) * along };
                const b = { x: p.x + Math.sin(theta) * along, y: p.y - Math.cos(theta) * along };
                // The walkable cut runs past the mapped width: the carriageway's corners and
                // inferred widths can reach further, which would strand walkers mid-crossing.
                life.area(
                  'crossing',
                  [stripRing(a, b, halfWidth + CROSSING_CUT_M / unitMeters)],
                  false,
                  [stripRing(a, b, halfWidth)],
                );
                // Give a whole group room to clear the road before turning at an unattached end.
                const reach = halfWidth + (CROSSING_CUT_M + CROSSING_WALK_PAST_M) / unitMeters;
                walkingLines.push({
                  points: [
                    { x: p.x - Math.cos(theta) * reach, y: p.y - Math.sin(theta) * reach },
                    { x: p.x + Math.cos(theta) * reach, y: p.y + Math.sin(theta) * reach },
                  ],
                  width: 3,
                  id: hashString(`${featureId}/crossing`),
                });
              }
              if (strips && unitMeters) {
                const bearing = Number(feature.properties.crossing_bearing ?? 0);
                const theta = (bearing * Math.PI) / 180;
                const reach = 1.5 / unitMeters;
                const a = { x: p.x - Math.sin(theta) * reach, y: p.y + Math.cos(theta) * reach };
                const b = { x: p.x + Math.sin(theta) * reach, y: p.y - Math.cos(theta) * reach };
                const road = classId(String(feature.properties.crossing_road ?? 'road_minor'));
                roads.mark({
                  shape: RoadShape.crosswalk,
                  at: p,
                  bearing,
                  width: Number(feature.properties.crossing_width ?? 6),
                });
                addStrip(
                  fills,
                  a,
                  b,
                  Number(feature.properties.crossing_width ?? 6) / 2 / unitMeters,
                  (q) =>
                    fills.vertex(
                      q.x,
                      q.y,
                      road,
                      0,
                      Flags.corridor | Flags.crossing,
                      id,
                      markingByte(Marking.crosswalk, bearing),
                    ),
                );
              }
              continue;
            }
            if (className === 'furniture' && variant === 8) {
              if (!isRegion)
                life.signal(
                  p,
                  Number(feature.properties.signal_radius ?? 4),
                  Number(feature.properties.signal_a ?? -1),
                  Number(feature.properties.signal_b ?? 90),
                  feature.properties.life_signal === 'mapped',
                  feature.properties.signal_layout === undefined
                    ? undefined
                    : parseSignalLayout(JSON.parse(String(feature.properties.signal_layout))),
                  {
                    id: featureId,
                    seed:
                      feature.properties.signal_seed === undefined
                        ? undefined
                        : parseControllerSeed(feature.properties.signal_seed),
                    stops:
                      feature.properties.signal_stops === undefined
                        ? undefined
                        : parseSignalStops(JSON.parse(String(feature.properties.signal_stops))),
                  },
                );
              continue;
            }
            if (marker || landmark) addMarkers(p);
            else if (!Number.isFinite(Number(feature.properties.seat_bearing))) addPoint(p, cls);
            if (landmark && !isRegion && unitMeters && inTileAt(p)) {
              life.flood(p, FLOOD.pointRadius / 2 / unitMeters);
            }
            const lit =
              !isRegion && litBy(className, String(feature.properties.kind), !!shopPosition, 0);
            if (lit && lit[0] !== Lit.home) glow?.place(lit, p, 0, hashString(featureId));
            if (isTree) addCrown(p);
            // A tree birds can land in, in the tile that holds it.
            const inTile = p.x >= 0 && p.x < EXTENT && p.y >= 0 && p.y < EXTENT;
            if (isTree && inTile) life.perch(p);
            if (className === 'building_station' && !isRegion) life.station(p);
            if (className === 'building_market' && !isRegion) life.market(p);
            if (folkloreSidecars && className === 'building_hospital' && !isRegion)
              life.hospital(featureId, p, 0);
            if (
              !isRegion &&
              className === 'furniture' &&
              variant >= 9 &&
              variant <= 11 &&
              unitMeters
            ) {
              addShop(p, SHOP.pointRadius / 2 / unitMeters);
            }
            if (className === 'building_market' && !isRegion && unitMeters) {
              addShop(p, SHOP.pointRadius / 2 / unitMeters, !!shopPosition);
            }
            if (place && inTile)
              life.place(
                p,
                place,
                0,
                false,
                Number(feature.properties.seat_bearing ?? NaN),
                typeof feature.properties.landmark_id === 'string'
                  ? feature.properties.landmark_id
                  : undefined,
                featureId,
              );
          }
        }
      } else if (feature.type === 2) {
        if (fireworks && !isRegion && isResidentialStreet(className, feature.properties.kind))
          residentialStreets.push(...rings);
        // The main streets of an old town are paths, and named like the main streets of today.
        const street =
          className === 'path' && feature.properties.past
            ? OLD_STREET_LABEL
            : streetLabel(className, feature.properties.kind);
        if (street && tile && typeof text === 'string' && text.trim()) {
          const run = runs?.get(rings);
          if (run) {
            const [slng, slat] = tileToLngLat(tile, run.mid);
            labels.push({
              id,
              text,
              ...street,
              lng: slng,
              lat: slat,
              angle: run.angle,
              run: [tileToLngLat(tile, run.from), tileToLngLat(tile, run.to)],
            });
          }
        }
        if (className === 'rail' && ribbons) for (const line of rings) roads.rail(line);
        if (className === 'water_stream' || className === 'water_river')
          for (const points of rings) creeks.push({ points, width });
        const road = streets?.get(feature);
        const closed = feature.properties.closed === true;
        const carriageway = !!road && width > 0;
        const kind = carriageway ? DeckKind.road : className === 'path' ? DeckKind.foot : className === 'rail' ? DeckKind.rail : undefined; // prettier-ignore
        if (ribbons && kind !== undefined) {
          const half = width / 2 || (kind === DeckKind.rail ? DECK.rail : DECK.foot);
          const tag = deckCells.push([flags | Flags.corridor, id]) - 1;
          for (const points of road?.rounded ?? rings)
            crossings.push({ points, half: kind === DeckKind.rail ? DECK.rail : half, kind, tag });
        }
        const { made } = feature.properties;
        const dirt = made ? made === 'earth' : unpaved?.has(featureId) === true,
          slabs = made ? made === 'concrete' : concrete?.has(featureId) === true;
        if (
          carriageway &&
          finest &&
          !isRegion &&
          !closed &&
          roadRank(className, feature.properties.kind) !== RoadRank.service
        )
          for (const line of road.rounded) fronts.push({ line, half: width / 2 });
        if (carriageway && ribbons)
          for (const path of road.paths)
            roads.line({
              ...path,
              width,
              rank: roadRank(className, feature.properties.kind),
              tag: roadCells.push([cls, flags | Flags.corridor, id]) - 1,
              oneway: feature.properties.oneway === 1 || feature.properties.oneway === -1,
              // Nobody knows how old the asphalt of an earlier year was, and a dirt road has none.
              ...(!feature.properties.past && !dirt && { id: hashString(featureId) }),
              ...(dirt && { dirt }),
              ...(slabs && { concrete: slabs }),
              ...(closed && { bare: closed }),
            });
        if (dirt && !isRegion) {
          const wide = width || TRACK_M;
          for (const points of rings) dirtRoads.push({ points, half: wide / 2 });
          if (!road) {
            const tag = roadCells.push([cls, flags | Flags.corridor, id]) - 1;
            for (const line of rings) tracks.push({ line, width: wide, tag });
          }
        }
        // Past where a river is mapped from bank to bank, its line is all there is of it.
        const brook = (a: TilePoint, b: TilePoint) =>
          risingRivers &&
          className === 'water_river' &&
          !riverAreas.some((polygon) =>
            insidePolygon(polygon, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
          )
            ? RiverPart.brook
            : 0;
        for (const line of road?.rounded ?? rings) {
          // Every vertex's cell too: GL_LINES drops a segment that never leaves one cell's
          // center diamond, so a line of many short segments (a meandering river at City
          // zoom) would break into dashes. Points always cover their cell.
          const vertex = (into: Builder, p: TilePoint, part: number) =>
            into.vertex(p.x, p.y, cls, height, flags, id, part);
          line.forEach((p, i) => vertex(points, p, brook(p, line[i + 1] ?? line[i - 1] ?? p)));
          for (let i = 1; i < line.length; i++) {
            const a = line[i - 1]!;
            const b = line[i]!;
            const part = brook(a, b);
            brooks ||= part > 0;
            vertex(lines, a, part);
            vertex(lines, b, part);
            if (strips && unitMeters && width > 0 && !carriageway)
              addStrip(fills, a, b, width / 2 / unitMeters, (p) =>
                fills.vertex(p.x, p.y, cls, 0, flags | Flags.corridor, id),
              );
          }
        }
        const sidewalks = (['left', 'right'] as const).flatMap((side) => {
          const p = feature.properties;
          if (p.sidewalk !== 'both' && p.sidewalk !== side) return [];
          const wide = Number(p[`sidewalk_${side}_width`] ?? p.sidewalk_width ?? 2);
          return wide > 0 ? [{ side, wide, left: side === 'left' ? 1 : -1 }] : [];
        });
        /** The way's lines as something follows them this far to their left, units. */
        const beside = (offset: number) =>
          road && unitMeters
            ? road.paths.map(
                (path) => roundLine(path, unitMeters, SIDEWALK_ROUNDING, offset).points,
              )
            : rings.map(distinct);
        if (strips && unitMeters && width > 0)
          for (const { wide, left } of sidewalks) {
            const [inner, outer] = [width / 2, width / 2 + wide].map(
              (m) => (m / unitMeters) * left,
            );
            for (const line of beside(outer!))
              for (const quad of sideBand(line, [inner!, outer!], width / 2 / unitMeters))
                addFan(fills, quad, (p) =>
                  fills.vertex(
                    ...([p.x, p.y, classId('path'), 0] as const),
                    flags | Flags.corridor | Flags.sidewalk,
                    id,
                    feature.properties.sidewalk_src === 'derived' ? WalkVariant.derived : 0,
                  ),
                );
          }
        // A tree row: a crown every crown's width along it.
        if (isTree && unitMeters && crown > 0) {
          let index = 0;
          for (const line of rings) {
            for (const p of pointsAlong(line, crown / unitMeters)) addCrown(p, index++);
          }
        }
        const isSiding = className === 'rail' && variant === 1;
        const isCanal = className === 'water_stream' && feature.properties.kind === CANAL_KIND;
        const lifeLine =
          isRegion || closed || feature.properties.kind === GroundKind.carts
            ? undefined
            : isSiding
              ? LifeLine.siding
              : isCanal
                ? LifeLine.canal
                : lifeLineFor[className];
        // Who walks across the fields keeps off it as off any other, and nobody builds on it.
        if (closed && unitMeters)
          for (const line of road?.rounded ?? [])
            for (const quad of sideBand(line, [width / 2 / unitMeters, -width / 2 / unitMeters]))
              life.area('carriageway', [[...quad, quad[0]!]]);
        if (!isRegion && unitMeters && lifeLine !== undefined && lifeLine <= LifeLine.roadMinor) {
          const kind = String(feature.properties.kind ?? '');
          if (
            !/^highway=(service|motorway|trunk)/.test(kind) &&
            !kind.endsWith('_link') &&
            !vendorRestricted
          )
            life.peddlerStreet(hashString(featureId));
          if (roadRank(className, kind) === RoadRank.service)
            life.serviceStreet(hashString(featureId));
          const half = (width || DEFAULT_ROAD_WIDTH_M) / 2;
          for (const line of road?.rounded ?? [])
            for (const quad of sideBand(line, [half / unitMeters, -half / unitMeters]))
              life.area('carriageway', [[...quad, quad[0]!]]);
          if (feature.properties.sidewalk_src !== 'derived') {
            const walked = sidewalks.map((sidewalk) => {
              const offset = ((half + sidewalk.wide / 2) / unitMeters) * sidewalk.left;
              return { ...sidewalk, offset, lines: beside(offset) };
            });
            rings.forEach((_, i) => {
              for (const { side, wide, offset, lines } of walked) {
                const id = hashString(`${featureId}/sidewalk-${side}`);
                if (vendorRestricted) life.restrictVendors(id);
                walkingLines.push({ points: sidewalkLine(lines[i]!, offset), width: wide, id });
              }
            });
          }
        }
        if (lifeLine !== undefined) {
          if (vendorRestricted) life.restrictVendors(hashString(featureId));
          if (dirt) life.dirtRoad(hashString(featureId));
          if (slabs) life.concreteStreet(hashString(featureId));
          if (feature.properties.parking === false) life.openStreet(hashString(featureId));
          const oneway =
            feature.properties.oneway === -1 ? -1 : feature.properties.oneway === 1 ? 1 : 0;
          for (const line of road?.lines ?? rings)
            life.line(line, lifeLine, width, hashString(featureId), oneway);
          const among = humps && !dirt && humpStreet(feature.properties);
          if (among) humpStreets.set(hashString(featureId), among);
        }
        if (
          !isRegion &&
          (className === 'barrier' || className === 'water_river' || className === 'water_stream')
        ) {
          for (const line of rings) life.obstacle(line, false);
          if (barrier !== undefined)
            for (const points of rings) raised.push({ kind: barrier, own: own24, size: 0, points });
          if (className === 'water_stream' && !isCanal) for (const line of rings) life.creek(line);
          // Of a river, the pieces past its mapped banks.
          if (className === 'water_river')
            for (const line of rings)
              for (let from = 0, i = 1; i <= line.length; i++)
                if (i === line.length || !brook(line[i - 1]!, line[i]!)) {
                  life.creek(line.slice(from, i));
                  from = i;
                }
          if (
            className === 'barrier' &&
            ['barrier=fence', 'barrier=wall', 'barrier=hedge'].includes(
              String(feature.properties.kind),
            )
          )
            for (const ring of rings) {
              const first = ring[0],
                last = ring.at(-1);
              if (ring.length >= 4 && first && last && first.x === last.x && first.y === last.y)
                life.area('peddler-exclusion', [ring]);
            }
        }
        // Streetlights line major and secondary roads (life/lights.ts), placed once all are in.
        const lanterns = isRegion || closed ? undefined : promenades?.get(featureId);
        if (closed) {
          // Nobody has put lamps up yet, nor are there any cars to light it.
        } else if (lanterns) {
          const street = hashString(String(feature.properties.name ?? featureId));
          for (const points of rings) strolled.push({ points, width, every: lanterns, street });
        } else if (isLitRoad(className, isRegion)) {
          const street = hashString(String(feature.properties.name ?? featureId));
          for (const line of rings) litLines.push({ points: line, width, street });
        } else if (!isRegion && (className === 'road_minor' || (dirt && !road)))
          for (const points of rings)
            lanes.push({
              points,
              width,
              id: hashString(featureId),
              track: !road || /^highway=(service|track)/.test(String(feature.properties.kind)),
            });
        if (road && !isRegion && !closed)
          for (const line of rings)
            glow?.street(line, className === 'road_major' ? Lit.major : lanterns || className === 'road_mid' ? Lit.mid : Lit.minor); // prettier-ignore
        const first = rings[0];
        if (landmark && first && first.length > 0) addMarkers(first[Math.floor(first.length / 2)]!);
      } else if (feature.type === 3) {
        let largest: { ring: TilePoint[]; polygon: TilePoint[][]; area: number } | undefined;
        const plan =
          ridges && tile && isRoofBuilding(className) && height > 0 && variant !== RoofShape.flat
            ? parseRoofPlan(feature.properties.roof_plan)
            : undefined;
        const planOrigin = plan && tile ? lngLatToTile(tile, ...plan.origin) : undefined;
        const planUnit =
          plan && tile ? roofFrame(plan.origin).metersPerTileUnit(tile.z) : undefined;
        // What walkers and parked cars keep out of: solid buildings (not grounds) and water.
        const overhead = feature.properties.detail_overhead === true;
        const walkableStep =
          !overhead &&
          feature.properties.detail_blocked === true &&
          className === 'building_part' &&
          !String(feature.properties.kind).startsWith('burial=') &&
          rawHeight > 0 &&
          rawHeight <= 0.2;
        const solid = !overhead && !walkableStep && isBuilding(className) && height > 0;
        const standingWater = className === 'water_area' || className === 'water_sea';
        const obstacle =
          !walkableStep &&
          (!!feature.properties.detail_blocked ||
            solid ||
            standingWater ||
            (!overhead && className === 'building_part') ||
            className === 'water_river' ||
            className === 'water_stream');
        const polygons = classifyRings(rings).map((polygon) => {
          const points: TilePoint[] = [];
          const coords: number[] = [];
          const holes: number[] = [];
          for (let r = 0; r < polygon.length; r++) {
            if (r > 0) holes.push(points.length);
            for (const p of polygon[r]!) {
              points.push(p);
              coords.push(p.x, p.y);
            }
          }
          const triangles = earcut(coords, holes.length ? holes : null, 2);
          const pieces =
            plan && planOrigin && tile
              ? partitionRoofTriangles(points, triangles, plan, planOrigin, tile.z)
              : undefined;
          return { polygon, points, triangles, pieces };
        });
        // One corrupt/degenerate fragment falls back for the entire feature, before emitting buffers.
        if (SHORES.has(className)) waters.push(...polygons.map(({ polygon }) => polygon));
        const usePlan = !!plan && polygons.every((p) => p.pieces !== undefined);
        // Whatever the map doesn't say of a roof goes by where it stands.
        const looked = quarters !== false && !past && !landmark && !!tile && !!unitMeters && isRoofBuilding(className) && height > 0; // prettier-ignore
        // A landmark is roofed as it is described, but for its color.
        const colored = !!roofColors && !!landmark && !past && !!tile && isRoofBuilding(className) && height > 0; // prettier-ignore
        const tracedAs = tracedColor(feature.properties.roof_color);
        const tagged = !!feature.properties.variant;
        const open = finest && !isRegion && !past ? openRoof(className, feature.properties, height) : undefined; // prettier-ignore
        if (open !== undefined) flags |= Flags.open;
        for (const { polygon, points, triangles, pieces: mapped } of polygons) {
          const outline = polygon[0]!;
          if (open !== undefined)
            raised.push({ kind: open, own: own24, size: height, points: outline });
          // Where the middle of a cut one is, each of its tiles would tell differently.
          const placed = looked || colored;
          const cut = placed && cutBySome(outline, tile, maxZoom ?? tile.z);
          const at = placed && !cut ? ringCentroid(outline) : undefined;
          const told = tracedAs ?? (feature.properties.roof as RoofColor | undefined);
          const place = placed && (roofColors || told) ? { colors: roofColors, id: own24, at: at && tileToLngLat(tile, at), told, worn: feature.properties.worn === true } : undefined; // prettier-ignore
          const own = looked
            ? roofLook({
                seed: ownSeed,
                className,
                kind: feature.properties.kind,
                painted,
                traced: !!tracedAs,
                ring: outline,
                whole: ridges && !plan && !tagged && polygon.length === 1,
                cut,
                unitMeters,
                ...(at ? quarterOn(at) : ANYWHERE),
                origin: (p) => tileToLngLat(tile, p),
                campus: at && campusOf(at),
                place,
              })
            : undefined;
          const paint = colored && place ? roofPaint(place, ownSeed / 2 ** 32, 1) : own?.paint;
          if (barrier !== undefined)
            raised.push({ kind: barrier, own: own24, size: 0, points: [...outline, outline[0]!] });
          if (own && at && finest && !isRegion && className === 'building' && inTileAt(at))
            houses.push({ ring: outline, quarter: quarterOn(at).quarter, seed: ownSeed });
          const roofId = paint === undefined ? meshId : (id | (paint << ID_BITS)) >>> 0;
          const shape = own && !tagged ? own.shape : variant;
          const ownOrigin = own?.plan && lngLatToTile(tile!, ...own.plan.origin);
          const parts = ownOrigin && partitionRoofTriangles(points, triangles, own.plan!, ownOrigin, tile!.z); // prettier-ignore
          if (!isRegion && finest && own && feature.properties.kind === FUEL)
            addForecourt(forecourt(outline, unitMeters!));
          if (ribbons && !isRegion && isBuilding(className) && height > 0)
            for (const n of wallRecords(polygon, height, EXTENT, frontage >= 0, ownSeed >>> 5)) walls.push(n); // prettier-ignore
          if (
            fireworks &&
            !isRegion &&
            className === 'building' &&
            isResidentialBuilding(feature.properties.kind)
          ) {
            const site = residentialSite(id, points, triangles, EXTENT);
            if (site) residential.push(site);
          }
          if (
            fireworks &&
            !isRegion &&
            unitMeters &&
            isRoofCandidate(className, feature.properties.kind, height, landmark) &&
            isCompactRoof(points, triangles, unitMeters)
          ) {
            const site = residentialSite(id, points, triangles, EXTENT);
            if (site) compactRoofs.push(site);
          }
          if (finest && !isRegion && className === 'trees') groves.push(polygon);
          if (!isRegion && className === 'farmland') fields.push(polygon);
          else if (!isRegion && className === 'building' && height > 0 && height <= COTTAGE_M)
            cottages.push({ ring: polygon[0]!, id: hashString(featureId) });
          if (!isRegion) {
            const wild = feature.properties.wild === true;
            if (wild && className === 'farmland') life.area('field', polygon);
            // Compound grounds stay walkable for their own population, but never host peddlers.
            else if (
              vendorRestricted ||
              (className === 'barrier' &&
                ['barrier=fence', 'barrier=wall', 'barrier=hedge'].includes(
                  String(feature.properties.kind),
                )) ||
              (isRoofBuilding(className) && height === 0) ||
              ['parking', 'pitch', 'park', 'paving', 'farmland'].includes(className) ||
              ['landuse=cemetery', 'amenity=grave_yard', GroundKind.golf].includes(
                String(feature.properties.kind),
              )
            )
              life.area('peddler-exclusion', polygon);
            if (className === 'parking') life.area('parking', polygon);
            // A curb ring encloses its island: vehicles keep off all of it, not just the curb.
            else if (walkableStep) life.area('vehicle-blocked', [polygon[0]!]);
            else if (solid || standingWater || feature.properties.detail_blocked)
              life.area('blocked', polygon, standingWater, undefined, className === 'seating');
            else if (className === 'trees')
              life.area(wild ? 'grove' : 'parking-exclusion', polygon);
            else if (parking && (className === 'planting' || className === 'shrubs'))
              life.bed(polygon);
          }
          const river =
            className === 'water_area' && riverAreas.some(([outer]) => outer === polygon[0]);
          if (river) rivers.push({ id, polygon });
          const base = fills.count;
          const ridge =
            !usePlan &&
            !parts &&
            ridges &&
            isRoofBuilding(className) &&
            height > 0 &&
            shape !== RoofShape.flat
              ? roofRidge(polygon[0]!, shape, unitMeters ?? 1)
              : undefined;
          // A flat roof has no ridge, but its letters still run along its walls.
          const facing =
            ridges && !ridge && isRoofBuilding(className) && height > 0
              ? wallAngle(polygon[0]!)
              : river
                ? RiverPart.water
                : variant;
          const pieces = usePlan ? mapped : parts;
          const originAt = usePlan ? planOrigin : ownOrigin;
          if (pieces && originAt && tile) {
            const frames = new Map<(typeof pieces)[number]['leaf'], RoofSurfaceFrame>();
            for (const piece of pieces) {
              let frame = frames.get(piece.leaf);
              if (!frame) {
                frame = plannedRoofFrame(
                  piece.leaf,
                  originAt,
                  usePlan ? planUnit! : unitMeters!,
                  own?.parts?.get(piece.leaf)?.shape ?? shape,
                );
                frames.set(piece.leaf, frame);
              }
              const start = fills.count;
              const partPaint = own?.parts?.get(piece.leaf)?.paint;
              const partId = partPaint === undefined ? roofId : (id | (partPaint << ID_BITS)) >>> 0;
              for (const p of piece.points) {
                fills.vertex(
                  p.x,
                  p.y,
                  cls,
                  height,
                  flags | Flags.ridged,
                  partId,
                  frame.angle,
                  0,
                  frame,
                );
              }
              fills.indices.push(start, start + 1, start + 2);
            }
          } else {
            for (const p of points) {
              if (ridge) {
                fills.vertex(
                  p.x,
                  p.y,
                  cls,
                  height,
                  flags | Flags.ridged,
                  roofId,
                  ridge.angle,
                  0,
                  ridge,
                );
              } else {
                fills.vertex(p.x, p.y, cls, height, flags, roofId, facing);
              }
            }
            for (const i of triangles) fills.indices.push(base + i);
          }
          const outer = polygon[0]!;
          // These footprints are read-only folklore inputs, never population or obstacles.
          if (!isRegion && (folkloreSidecars || harvestSidecars) && className === 'farmland')
            life.field(featureId, className, polygon);
          if (
            folkloreSidecars &&
            !isRegion &&
            className === 'grass' &&
            feature.properties.kind !== GroundKind.golf
          )
            // prettier-ignore
            life.field(featureId, className, polygon);
          // Grass that nobody has mapped is no lawn: houses may be built there.
          if (
            lawnSidecars &&
            !isRegion &&
            className === 'grass' &&
            feature.properties.wild !== true &&
            feature.properties.kind !== GroundKind.golf
          )
            life.lawn(polygon);
          if (folkloreSidecars && !isRegion && className === 'building_hospital') {
            const center = ringCentroid(outer);
            // signedArea is the doubled shoelace area, so divide by two before finding a radius.
            life.hospital(featureId, center, Math.sqrt(Math.abs(signedArea(outer)) / 2 / Math.PI));
          }
          if (
            folkloreSidecars &&
            !isRegion &&
            isBuilding(className) &&
            className !== 'building_part' &&
            height > 0
          ) {
            let anchor = ringCentroid(outer);
            if (!insidePolygon(polygon, anchor))
              for (let t = 0; t < triangles.length; t += 3) {
                const a = points[triangles[t]!]!,
                  b = points[triangles[t + 1]!]!,
                  c = points[triangles[t + 2]!]!;
                const p = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
                if (insidePolygon(polygon, p)) {
                  anchor = p;
                  break;
                }
              }
            if (insidePolygon(polygon, anchor)) life.roof(featureId, polygon, anchor, height);
          }
          if (
            !isRegion &&
            className === 'grass' &&
            ['landuse=cemetery', 'amenity=grave_yard'].includes(String(feature.properties.kind))
          )
            life.cemeteryArea(featureId, polygon, !finest);
          if (!isRegion && finest) {
            if (
              className === 'building_part' &&
              String(feature.properties.kind).startsWith('burial=')
            ) {
              if (typeof feature.properties.detail_parent === 'string')
                life.burialParent(feature.properties.detail_parent);
              const center = ringCentroid(outer);
              const wx = Math.round(tile.x * EXTENT + center.x),
                wy = Math.round(tile.y * EXTENT + center.y);
              burialHash ??= hashString(featureId);
              life.grave(center, featureId, graveSeed(burialHash, wx, wy), [wx, wy]);
            }
          }
          if (!isRegion && obstacle) life.obstacle(outer, true);
          if (humps && !isRegion && SCHOOLS.has(String(feature.properties.kind)))
            schools.push(outer);
          if (!isRegion && !isClosed({ feature, rings }) && plazaClasses.has(className))
            life.line(outer, LifeLine.plaza);
          if (!isRegion && className === 'parking' && unitMeters) {
            for (const { p, hx, hy } of parkingStalls(polygon, unitMeters)) life.spot(p, hx, hy);
          }
          const area = Math.abs(signedArea(outer));
          if (!largest || area > largest.area) largest = { ring: outer, polygon, area };
        }
        if (largest) {
          const center = ringCentroid(largest.ring);
          if (
            !isRegion &&
            className === 'grass' &&
            ['landuse=cemetery', 'amenity=grave_yard'].includes(String(feature.properties.kind))
          ) {
            life.cemetery(center, Math.sqrt(largest.area / 2 / Math.PI));
          }
          if (isBuilding(className)) addPoint(center, cls);
          // `signedArea` is twice the area.
          const area = (largest.area / 2) * (unitMeters ?? 0) ** 2;
          if (!isRegion && inTileAt(center) && isHome(className, height, area)) {
            const own = hashString(featureId) & 0xffffff;
            const empty = overgrowth && !!quarters && !past && isEmpty(own, quarterAt(quarters, ...tileToLngLat(tile!, center)).quarter); // prettier-ignore
            homes.push(id, center.x, center.y, empty ? -own : own, ...wallBox(largest.ring));
          }
          const lit = !isRegion && height > 0 && litBy(className, String(feature.properties.kind), frontage >= 0, area); // prettier-ignore
          if (lit) glow?.place(lit, center, area, hashString(featureId), largest.polygon);
          // One mark to a building, on its roof: where its name or its shop is, in the tile that holds
          // that, or else in the middle of its first piece, if neighboring tiles have others.
          const { label_lng, label_lat } = feature.properties;
          const anchor =
            tile && typeof label_lng === 'number' && typeof label_lat === 'number'
              ? lngLatToTile(tile, label_lng, label_lat)
              : shopPosition;
          const [xs, ys] = [largest.ring.map((q) => q.x), largest.ring.map((q) => q.y)];
          const [west, north] = [Math.min(...xs), Math.min(...ys)];
          // Whether the building is also in the tile that holds the anchor, as far as this one sees.
          const reaches = (at: number, from: number, to: number) =>
            at < 0 ? from < 0 : at < EXTENT ? to > 0 && from < EXTENT : to > EXTENT;
          const mark =
            anchor &&
            reaches(anchor.x, west, Math.max(...xs)) &&
            reaches(anchor.y, north, Math.max(...ys))
              ? anchor
              : { x: west, y: north };
          // Of a mall in several colors, only the part with the name has the sign.
          if (inTileAt(mark) && (text !== undefined || !tracedAs))
            addMarkers(
              anchor && polygons.some(({ polygon }) => insidePolygon(polygon, anchor))
                ? anchor
                : placeOn(largest.polygon),
              // A cross is on a church, not in its grounds.
              isRegion || height > 0,
            );
          // A landmark is floodlit at night, over its whole footprint (life/lights.ts).
          if (!isRegion && landmark && inTileAt(center)) {
            const reach = Math.max(
              ...largest.ring.map((q) => Math.hypot(q.x - center.x, q.y - center.y)),
            );
            life.flood(center, reach);
          }
          // A shop or market glows while it is open (life/lights.ts), from its tile.
          if (!isRegion && (className === 'building_market' || frontage >= 0)) {
            const reach = Math.max(
              ...largest.ring.map((q) => Math.hypot(q.x - center.x, q.y - center.y)),
            );
            addShop(center, reach, true, wallBox(largest.ring));
          }
          // A roost belongs to the tile that holds it, not to its neighbors' buffers.
          const inside = center.x >= 0 && center.x < EXTENT && center.y >= 0 && center.y < EXTENT;
          if (!isRegion && inside && roostClasses.has(className)) {
            life.roost(center, habitatOf(className));
          }
          if (!isRegion && className === 'building_station') life.station(center);
          if (!isRegion && className === 'building_market') life.market(center);
          // A place people gather at, owned by the tile that holds its center.
          if (!isRegion && place && inside) {
            // `signedArea` is twice the area; the radius of a circle as big.
            const radius = Math.sqrt(largest.area / 2 / Math.PI);
            life.place(
              center,
              place,
              radius,
              isBuilding(className) && height > 0,
              NaN,
              typeof feature.properties.landmark_id === 'string'
                ? feature.properties.landmark_id
                : undefined,
              featureId,
            );
          }
        }
      }
    }
  }

  for (const line of walkingLines) life.line(line.points, LifeLine.path, line.width, line.id);
  if (unitMeters && life.crossingAnchors.length) {
    const access = new RoadAccess(life.roadPolygons, life.crossingCuts);
    finalizeControlledCrossings(life.crossingAnchors, life.roadPolygons, 1 / unitMeters, access);
    const routes = controlledCrossingConnectors(
      life.crossingAnchors,
      life.walkingLinesView,
      life.roadPolygons,
      life.crossingCuts,
      life.walkingObstacles(1 / unitMeters, stripRing),
      1 / unitMeters,
      hashString,
      access,
    );
    life.joinWalking(routes.joins, routes.connectors);
    if (strips)
      for (const crossing of life.crossingAnchors)
        for (const side of crossing.sides ?? [])
          for (const pad of side.pads) {
            const vertices = pad.slice(0, -1),
              base = main.fills.count;
            for (const p of vertices)
              main.fills.vertex(
                p.x,
                p.y,
                classId('path'),
                0,
                Flags.corridor | Flags.sidewalk,
                registry.index(crossing.id),
                0,
              );
            for (const i of earcut(vertices.flatMap((p) => [p.x, p.y])))
              main.fills.indices.push(base + i);
          }
  }
  if (tile) life.splitSignalRoads((p) => lngLatToTile(tile, ...p), hashString);
  if (unitMeters && tile && tile.z >= LIFE_TILE_MIN_ZOOM)
    life.splitRoadJunctions(1 / unitMeters, ROAD_SPLIT_CLEARANCE_M);
  if (harvestSidecars && tile) life.placeDrying(tile);
  if (humps && finest && tile && buildings) {
    const placed = life.placeHumps(tile, {
      streets: humpStreets,
      schools,
      homes: (at, reach) => [...buildings([at], reach)].length,
      marks: main.roads.marked,
    });
    for (let i = 0; i < placed.length; i += HUMP_STRIDE) {
      const [x = 0, y = 0, hx = 0, hy = 0, width = 0] = placed.subarray(i, i + HUMP_STRIDE);
      const bearing = (Math.atan2(hx, -hy) * 180) / Math.PI;
      main.roads.mark({ shape: RoadShape.hump, at: { x, y }, bearing, width });
    }
  }
  if (unitMeters && tile && tile.z >= LIFE_TILE_MIN_ZOOM) life.placeRoadTrees(trees, unitMeters);

  if (unitMeters && tile) {
    if (fireworks)
      residential.push(
        ...neighborhoodSites(compactRoofs, residential, residentialStreets, unitMeters),
      );
    const origin = { x: tile.x * EXTENT, y: tile.y * EXTENT };
    const streets: number[] = [];
    const lamps = placeTileLamps(litLines, unitMeters, EXTENT, origin, streets);
    life.addLamps(lamps, false, 'streetlight', streets);
    const across = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
    if (strolled.length) {
      const others = [...litLines, ...lanes];
      const row = placePromenadeLamps(strolled, others, unitMeters, across, EXTENT, origin);
      life.addLamps(row.lamps, false, 'lantern', row.streets);
    }
    if (loneLamps && tile.z >= LONE.zoom) {
      const lit = [...litLines, ...strolled].map(({ points }) => points);
      const lone = placeLoneLamps({ lanes, cottages, fields, lit }, unitMeters, across, EXTENT, origin); // prettier-ignore
      life.addLamps(lone, false, 'bulb');
    }
  }

  const roadsOf = new Map<ReturnType<typeof ground>, RoadMesh>();
  /** What no drive goes over. */
  const barred = () => [
    ...main.crossings.flatMap(({ kind, points }) => (kind === DeckKind.rail ? [points] : [])),
    ...creeks.map(({ points }) => points),
    // Nobody drives through a tree: it stands as wide as a drive is, either way.
    ...street.flatMap(({ rings }) => {
      const { x, y } = rings[0]![0]!;
      const wide = DRIVES.half / unitMeters!;
      return [
        [{ x: x - wide, y }, { x: x + wide, y }], // prettier-ignore
        [{ x, y: y - wide }, { x, y: y + wide }], // prettier-ignore
      ];
    }),
  ];
  /** The trees along its creeks, in pieces. */
  const alongCreeks = (): TilePoint[][] => {
    if (!planting.creeks || !unitMeters) return [];
    const areas = features
      .filter((one) => isOf(one, 3, (name) => KEPT.has(name)))
      .flatMap(({ rings }) => classifyRings(rings));
    return creekBands(
      features
        .filter(
          (one) =>
            isOf(one, 2, (name) => name === 'water_stream') &&
            one.feature.properties.kind !== CANAL_KIND,
        ) // prettier-ignore
        .flatMap(({ rings }) => rings),
      areas,
      planting.creeks,
      tile!,
    );
  };
  const bands = alongCreeks();
  let joints: Float32Array | undefined, lots: Float32Array | undefined;
  for (const g of unitMeters && ribbons ? [main, regional] : []) {
    const mesh = g.roads.finish(unitMeters!, EXTENT, buildings);
    // Farm tracks lie under the streets they come to, and change nothing about them.
    const farm = new RoadBuilder();
    if (g === main && tracks.length) {
      const paths = bendRoads(
        tracks.map(({ line }) => distinct(line)),
        unitMeters!,
      );
      tracks.forEach(({ width, tag }, i) =>
        farm.line({ ...paths[i]!, width, tag, rank: RoadRank.service, oneway: false, dirt: true }),
      );
      const { records } = farm.finish(unitMeters!, EXTENT);
      mesh.records = Float32Array.from([...records, ...mesh.records]);
    }
    const decks = findDecks(g.crossings, waters, creeks, unitMeters!);
    const bridges = packDecks(decks, unitMeters!, EXTENT, tile!);
    if (bridges) mesh.bridges = bridges;
    if (bridges && g === main) joints = deckJoints(decks, unitMeters!, EXTENT);
    for (const deck of strips ? decks : []) {
      const [flags, id] = deckCells[deck.tag]!;
      const cls = classId(deck.kind === DeckKind.rail ? 'rail' : 'path');
      const variant = deck.kind === DeckKind.road ? WalkVariant.deck : 0;
      for (const [inner, outer] of deckBands(deck))
        for (const quad of sideBand(deck.points, [inner / unitMeters!, outer / unitMeters!]))
          addFan(g.fills, quad, (p) => g.fills.vertex(p.x, p.y, cls, 0, flags, id, variant));
    }
    const drives = g === main && buildings && driveways(houses, fronts, buildings, barred(), unitMeters!, DRIVE_CODE); // prettier-ignore
    if (drives) mesh.drives = drives;
    // Nobody knows which land lay idle in an earlier year, nor where no quarter is told.
    if (overgrowth && g === main && buildings && quarters && finest)
      lots = emptyLots(fronts, buildings, [...lotBars(features, mesh.drives), ...bands.map((band) => ({ rings: [band] }))], (p) => quarterAt(quarters, ...tileToLngLat(tile, p)).quarter, unitMeters!, EXTENT); // prettier-ignore
    if (g === main && lots) mesh.lots = lots;
    if (mesh.records.length === 0 && !bridges) continue;
    roadsOf.set(g, mesh);
    // The cells' streets, in the same shape.
    for (const roads of strips ? [farm, g.roads] : [])
      roads.outlines(unitMeters!, (polygon, tag) => {
        const [cls, flags, id] = roadCells[tag]!;
        addFan(g.fills, polygon, (p) => g.fills.vertex(p.x, p.y, cls, 0, flags, id));
      });
  }

  if (bands.length) {
    woods = true;
    const id = registry.index(CREEK_TREES, () => featureInfo(CREEK_TREES, 'trees', {}));
    for (const band of bands)
      addFan(main.fills, band, (p) =>
        main.fills.vertex(p.x, p.y, classId('trees'), 0, 0, id, TREE_BAND),
      );
  }

  const finish = (g: ReturnType<typeof ground>): GroundGeometry & { roads?: RoadMesh } => ({
    ...(roadsOf.get(g) ? { roads: roadsOf.get(g) } : {}),
    fills: { ...g.fills.finish(), indices: Uint32Array.from(g.fills.indices) },
    lines: g.lines.finish(),
    points: g.points.finish(),
  });
  const seasonal = rawSeasonal.length ? encodeSeasonalPayload(rawSeasonal) : undefined;
  const own = {
    ...finish(main),
    ...(walls.length ? { walls: Int16Array.from(walls) } : {}),
  };
  const marks = tileMarks(own);
  const byWater =
    finest &&
    shores.length > 0 &&
    shoreTrees(trees, groves, shores, quietIn(features, unitMeters!), unitMeters!, EXTENT);
  const banks =
    tile && unitMeters && ribbons && rivers.length
      ? riverBanks(rivers, riverLines, tile, unitMeters)
      : [];
  if (gates.length) {
    const standing = raised.filter(({ kind }) => kind >= Raised.wall).map(({ points }) => points);
    const roads = [...litLines, ...lanes];
    for (const { at, own } of gates)
      raised.push({ kind: Raised.gate, own, size: 0, points: gateAcross(at, standing, roads, unitMeters!) }); // prettier-ignore
  }
  if (lots) raised.push(...lotFronts(lots));
  const onPosts = packRaised(raised);
  const river = packBanks(banks);
  const lights = glow?.finish();
  const lived = life.finish();
  if (parking && unitMeters) markMallLots(lived.areas, features, unitMeters);
  if (unitMeters && dirtRoads.length)
    for (const tree of trees)
      tree[5] = dustyKind(tree[5], dustNear(dirtRoads, { x: tree[0], y: tree[1] }, unitMeters));
  return {
    ...own,
    ...(marks ? { marks } : {}),
    ...(river || brooks ? { banks: bankMesh(banks, unitMeters ?? 1) } : {}),
    crowns: {
      ...crowns.finish(),
      indices: Uint32Array.from(crowns.indices),
      surface: Float32Array.from(crownSurface),
      surfaceSize: 4,
    },
    ...(trees.length ? { trees: packTrees(trees) } : {}),
    ...(woods ? { woods } : {}),
    ...(byWater ? { shoreTrees: byWater } : {}),
    ...(homes.length ? { homes: Float32Array.from(homes) } : {}),
    ...(onPosts ? { raised: onPosts } : {}),
    ...(lights ? { glow: lights } : {}),
    region: finish(regional),
    labels,
    life: {
      ...lived,
      ...(river ? { banks: river } : {}),
      ...(joints ? { joints } : {}),
      ...(lots ? { lots: lots.slice() } : {}),
      ...(seasonal ? { seasonalPayload: seasonal } : {}),
    },
    ...(utilities.length ? { utilities } : {}),
    ...(seasonal ? { seasonal } : {}),
    ...(fireworks ? { residential: packResidentialSites(residential) } : {}),
  };
}

/** The buffers to transfer (not copy) from the worker. */
export function transferables(geometry: TileGeometry): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  const { region, banks } = geometry;
  for (const g of [
    ...(banks ? [banks] : []),
    geometry.fills,
    geometry.crowns,
    geometry.lines,
    geometry.points,
    region.fills,
    region.lines,
    region.points,
  ]) {
    out.push(
      g.positions.buffer as ArrayBuffer,
      g.meta.buffer as ArrayBuffer,
      g.ids.buffer as ArrayBuffer,
      g.ridge.buffer as ArrayBuffer,
    );
    if (g.surface) out.push(g.surface.buffer as ArrayBuffer);
  }
  if (banks) out.push(banks.indices.buffer as ArrayBuffer);
  out.push(
    geometry.fills.indices.buffer as ArrayBuffer,
    geometry.crowns.indices.buffer as ArrayBuffer,
    region.fills.indices.buffer as ArrayBuffer,
    ...lifeTransferables(geometry.life),
  );
  for (const roads of [geometry.roads, region.roads])
    if (roads)
      out.push(
        roads.records.buffer as ArrayBuffer,
        ...(roads.keys ? [roads.keys.buffer as ArrayBuffer] : []),
        ...(roads.concrete ? [roads.concrete.buffer as ArrayBuffer] : []),
        ...(roads.bridges ? [roads.bridges.buffer as ArrayBuffer] : []),
        ...(roads.drives ? [roads.drives.buffer as ArrayBuffer] : []),
        ...(roads.lots ? [roads.lots.buffer as ArrayBuffer] : []),
      );
  if (geometry.trees) out.push(geometry.trees.buffer as ArrayBuffer);
  if (geometry.walls) out.push(geometry.walls.buffer as ArrayBuffer);
  if (geometry.marks) out.push(geometry.marks.buffer as ArrayBuffer);
  if (geometry.shoreTrees) out.push(geometry.shoreTrees.buffer as ArrayBuffer);
  if (geometry.homes) out.push(geometry.homes.buffer as ArrayBuffer);
  if (geometry.raised) out.push(geometry.raised.buffer as ArrayBuffer);
  if (geometry.glow) out.push(geometry.glow.buffer as ArrayBuffer);
  if (geometry.residential) out.push(geometry.residential.buffer as ArrayBuffer);
  return out;
}

/** Coverage-only requests triangulate roofs without constructing ground, Life or GPU buffers. */
export function buildResidentialSites(
  layers: Readonly<Record<string, TileLayerLike>>,
  registry: IdRegistry,
  tile: TileAddress,
): ResidentialSites {
  const mapped: ResidentialSite[] = [],
    roofs: ResidentialSite[] = [],
    streets: TilePoint[][] = [];
  const meters = metersPerUnit(tile);
  for (const [name, layer] of Object.entries(layers)) {
    const scale = EXTENT / layer.extent;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i),
        props = feature.properties;
      if (props.region === true) continue;
      const road = feature.type === 2 && isResidentialStreet(props.class, props.kind);
      const explicit = isResidentialBuilding(props.kind);
      const roof = isRoofCandidate(
        props.class,
        props.kind,
        Number(props.height),
        props.landmark === true,
      );
      if (!road && !(feature.type === 3 && props.class === 'building' && (explicit || roof)))
        continue;
      const rings = feature
        .loadGeometry()
        .map((ring) => ring.map((p) => ({ x: p.x * scale, y: p.y * scale })));
      if (road) {
        streets.push(...rings);
        continue;
      }
      for (const polygon of classifyRings(rings)) {
        const points: TilePoint[] = [],
          coords: number[] = [],
          holes: number[] = [];
        for (let r = 0; r < polygon.length; r++) {
          if (r) holes.push(points.length);
          for (const p of polygon[r]!) {
            points.push(p);
            coords.push(p.x, p.y);
          }
        }
        const triangles = earcut(coords, holes.length ? holes : null, 2);
        if (!explicit && !isCompactRoof(points, triangles, meters)) continue;
        const featureId = String(props.id ?? `${name}/${i}`);
        const id = registry.index(featureId, () => featureInfo(featureId, 'building', props));
        const site = residentialSite(id, points, triangles, EXTENT);
        if (site) (explicit ? mapped : roofs).push(site);
      }
    }
  }
  return packResidentialSites([...mapped, ...neighborhoodSites(roofs, mapped, streets, meters)]);
}
