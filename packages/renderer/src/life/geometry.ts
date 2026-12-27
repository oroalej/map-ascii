/**
 * What the life layer (SPEC.md §4 "Life layer") needs from a tile: the lines its agents move
 * along and the places birds gather over, in tile units. Built in the tile worker next to the
 * render geometry (raster/geometry.ts), and kept on the main thread for the simulation.
 */
import type {
  PlaceKind,
  SignalLayout,
  SignalStops,
  CrossingController,
  SeasonalDisplayRecord,
  SeasonalCarnivalRecord,
  SeasonalRecord,
} from '@atlas/shared';
import { parseSeasonalTileRecord, type TileAddress } from '@atlas/shared';
import { humpSites, type HumpPlaces } from './hump-sites';
import { dryingStrips } from './palay';
import { roadTrees } from '../raster/road-trees';
import type { TreeRecord } from '../raster/tree-records';
import type { TilePoint } from '../raster/geometry';
import type { WallBox } from '../raster/homes';
import { Habitat } from './birds';
import { areaTransferables, type PackedAreas } from './areas';

/** Raw worker payloads remain transferable until a seasonal consumer needs validated records. */
export type SeasonalPayload = Uint8Array | readonly SeasonalRecord[];
const decodedSeasons = new WeakMap<SeasonalPayload, readonly SeasonalRecord[]>();
const NO_SEASONAL_RECORDS: readonly SeasonalRecord[] = [];
export const encodeSeasonalPayload = (values: readonly string[]) =>
  new TextEncoder().encode(JSON.stringify(values));
export function seasonalRecords(payload: SeasonalPayload | undefined): readonly SeasonalRecord[] {
  if (!payload) return NO_SEASONAL_RECORDS;
  if (!(payload instanceof Uint8Array)) return payload;
  const cached = decodedSeasons.get(payload);
  if (cached) return cached;
  const records: SeasonalRecord[] = [];
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(payload));
    const values: unknown[] = Array.isArray(value) ? value : [];
    // Bunting runs decode into their rows here; everything downstream sees rows.
    for (const raw of values) records.push(...parseSeasonalTileRecord(raw));
  } catch {
    /* A malformed envelope cannot invalidate ordinary map geometry. */
  }
  decodedSeasons.set(payload, records);
  return records;
}
type PhysicalRecord = SeasonalDisplayRecord | SeasonalCarnivalRecord;
const physicalSeasons = new WeakMap<
  LifeGeometry,
  {
    payload: SeasonalPayload | undefined;
    trees: LifeGeometry['seasonalTrees'];
    rides: LifeGeometry['seasonalRides'];
    records: readonly PhysicalRecord[];
  }
>();
/** What a season sets up on the ground: its trees, and its carnivals with the ground they take. */
export const installationRecords = (life: LifeGeometry): readonly PhysicalRecord[] =>
  [
    ...(life.seasonalTrees ?? []),
    ...(life.seasonalRides ?? []),
    ...seasonalRecords(life.seasonalPayload),
  ].filter((r): r is PhysicalRecord => r.kind === 'christmas-tree' || r.kind === 'carnival');
export function physicalSeasonalRecords(life: LifeGeometry): readonly PhysicalRecord[] {
  const saved = physicalSeasons.get(life);
  if (
    saved &&
    saved.payload === life.seasonalPayload &&
    saved.trees === life.seasonalTrees &&
    saved.rides === life.seasonalRides
  )
    return saved.records;
  const records = installationRecords(life).filter(
    (r) => r.kind !== 'carnival' || r.style !== 'midway',
  );
  physicalSeasons.set(life, {
    payload: life.seasonalPayload,
    trees: life.seasonalTrees,
    rides: life.seasonalRides,
    records,
  });
  return records;
}

/**
 * Floats per lamp: head x/y, state, seed, pool center x/y, and road center x/y.
 * Kept with the geometry format so builders do not import lighting and simulation tuning.
 */
export const LAMP_STRIDE = 8;
/** What a lamp looks like: one on an arm over the street, a plaza's lantern, or a lone bulb (raster/lone-lamps.ts). */
export const LAMP_STYLES = ['streetlight', 'lantern', 'bulb'] as const;
export type LampStyle = (typeof LAMP_STYLES)[number];

/** The kind of a life polyline; agents keep to lines of kinds they can use (life/config.ts). */
export const LifeLine = {
  roadMajor: 0,
  roadMid: 1,
  roadMinor: 2,
  path: 3,
  /** The outline of a park or plaza, which people stroll around. */
  plaza: 4,
  river: 5,
  rail: 6,
  /** A siding, spur, or yard track: trains stand by here, and running trains keep off. */
  siding: 7,
  /** A canal: small boats only. */
  canal: 8,
} as const;
export type LifeLine = (typeof LifeLine)[keyof typeof LifeLine];

/** Line classes agents move along. */
export const lifeLineFor: Readonly<Partial<Record<string, LifeLine>>> = {
  road_major: LifeLine.roadMajor,
  road_mid: LifeLine.roadMid,
  road_minor: LifeLine.roadMinor,
  path: LifeLine.path,
  water_river: LifeLine.river,
  rail: LifeLine.rail,
};

/** The OSM kind of a stream that small boats use (other streams stay empty). */
export const CANAL_KIND = 'waterway=canal';

/** Places people gather at, in `LifeGeometry.places` (rhythm.ts `PLACE_KINDS` order). */
export const PLACE_CODES: readonly PlaceKind[] = [
  'worship',
  'school',
  'pitch',
  'monument',
  'bench',
  'fountain',
  'farm',
];
export const placeCode = (kind: PlaceKind) => PLACE_CODES.indexOf(kind);

/**
 * The place a feature is, if people gather there: churches and schools (their buildings, or
 * their grounds), sports pitches, monuments, benches and fountains (`furniture` variants 1 and
 * 2, classes.ts), and farmland.
 */
export function placeFor(className: string, variant: number): PlaceKind | undefined {
  switch (className) {
    case 'building_religious':
      return 'worship';
    case 'building_school':
      return 'school';
    case 'pitch':
      return 'pitch';
    case 'monument':
      return 'monument';
    case 'farmland':
      return 'farm';
    case 'furniture':
      return variant === 1 ? 'bench' : variant === 2 ? 'fountain' : undefined;
    default:
      return undefined;
  }
}

/** Area classes whose outline people stroll around. */
export const plazaClasses: ReadonlySet<string> = new Set(['park']);

/** Area classes birds gather over (each a life/birds.ts `Habitat`, `habitatOf`). */
export const roostClasses: ReadonlySet<string> = new Set([
  'park',
  'paving',
  'trees',
  'grass',
  'farmland',
  'water_area',
]);

export type CrossingSide = {
  gate: [TilePoint, TilePoint];
  inward: TilePoint;
  centre: TilePoint;
  pads: TilePoint[][];
  slots: TilePoint[];
  /** Stable row/column identities, even when clipping removes earlier candidates. */
  slotIds: number[];
};
export type ControlledCrossingAnchor = {
  id: string;
  controller: CrossingController;
  anchor: TilePoint;
  bearing: number;
  width: number;
  lineId: number;
  quad?: TilePoint[];
  sides?: [CrossingSide, CrossingSide];
};

/** Observer-only mapped footprints; ordinary obstacle and place arrays stay unchanged. */
export type LifeFootprint = { id: string; rings: TilePoint[][] };
/** `height`: how high it is, m, where that is known. */
export type LifeRoof = LifeFootprint & { anchor: TilePoint; height?: number };
export type LifeField = LifeFootprint & { kind: 'farmland' | 'grass' };

/** Coordinates transfer as buffers; feature metadata contains no per-vertex objects. */
export type PackedFootprints<T> = {
  items: T[];
  coords: Float32Array;
  ringStarts: Uint32Array;
  polygonStarts: Uint32Array;
};
class FootprintBuilder<T> {
  private items: T[] = [];
  private coords: number[] = [];
  private ringStarts: number[] = [];
  private polygonStarts: number[] = [];
  get length() {
    return this.items.length;
  }
  add(item: T, rings: readonly (readonly TilePoint[])[]) {
    this.items.push(item);
    this.polygonStarts.push(this.ringStarts.length);
    for (const ring of rings) {
      this.ringStarts.push(this.coords.length / 2);
      for (const p of ring) this.coords.push(p.x, p.y);
    }
  }
  finish(): PackedFootprints<T> {
    return {
      items: this.items,
      coords: Float32Array.from(this.coords),
      ringStarts: Uint32Array.from([...this.ringStarts, this.coords.length / 2]),
      polygonStarts: Uint32Array.from([...this.polygonStarts, this.ringStarts.length]),
    };
  }
}
export function packFootprints<T extends LifeFootprint>(
  items: readonly T[],
): PackedFootprints<Omit<T, 'rings'>> {
  const builder = new FootprintBuilder<Omit<T, 'rings'>>();
  for (const { rings, ...item } of items) builder.add(item, rings);
  return builder.finish();
}
/** Called once per immutable tile by the folklore geometry cache. */
export function unpackFootprints<T>(
  packed: PackedFootprints<T> | undefined,
): (T & { rings: TilePoint[][] })[] {
  if (!packed) return [];
  return packed.items.map((item, i) => {
    const rings: TilePoint[][] = [];
    for (let r = packed.polygonStarts[i]!; r < packed.polygonStarts[i + 1]!; r++) {
      const ring: TilePoint[] = [];
      for (let p = packed.ringStarts[r]!; p < packed.ringStarts[r + 1]!; p++)
        ring.push({ x: packed.coords[p * 2]!, y: packed.coords[p * 2 + 1]! });
      rings.push(ring);
    }
    return { ...item, rings };
  });
}

export const CREEK_STRIDE = 3;
export type LifeGeometry = {
  hospitals?: { id: string; x: number; y: number; radius: number }[];
  worshipIds?: [number, string][];
  fields?: PackedFootprints<Omit<LifeField, 'rings'>>;
  /** Mapped grass, where no new building goes up; only in a city with construction sites. */
  lawns?: PackedFootprints<object>;
  roofs?: PackedFootprints<Omit<LifeRoof, 'rings'>>;
  seasonalPayload?: SeasonalPayload;
  /** Only ground installations enter simulation; overhead seasonal ornaments remain render-only. */
  seasonalTrees?: readonly SeasonalDisplayRecord[];
  seasonalRides?: readonly SeasonalCarnivalRecord[];
  /** Buffered mapped commerce centers: additive spawn streams, and who belongs to a centre. */
  commerce?: Float32Array;
  /** Buffered signal centers, radius in meters, two bearings, mapped flag. */
  signals?: Float32Array;
  /** Geographic approach records, aligned with signal centers; absent for legacy archives. */
  signalLayouts?: (SignalLayout | undefined)[];
  /** Exact scalar uint32 values; undefined distinguishes old archives from seed zero. */
  signalSeeds?: (number | undefined)[];
  signalStops?: (SignalStops | undefined)[];
  controlledCrossings?: ControlledCrossingAnchor[];
  /** Stable feature identities for line copies in adjacent tiles. */
  lineIds?: Uint32Array;
  /** Where palay can dry (life/palay.ts `DRYING_STRIDE`); only in a city with a harvest scene. */
  drying?: Float32Array;
  /** Its speed humps (life/hump-sites.ts `HUMP_STRIDE`), in the archive's finest tiles only. */
  humps?: Float32Array;
  /** The two ends of each joint between a road and its bridge (raster/bridges.ts): x, y, x, y. */
  joints?: Float32Array;
  /** Its empty lots, in records as raster/empty-lots.ts has them. */
  lots?: Float32Array;
  /** The trees beside streets, where there are any (raster/road-trees.ts `ROAD_TREE_STRIDE`). */
  roadTrees?: Float32Array;
  /** Where chickens are kept (life/chicken-yards.ts `YARD_STRIDE`); only in a city with roosters. */
  yards?: Float32Array;
  /** Its rivers' banks, `BANK_STRIDE` numbers a sample: ask life/river-level.ts what is dry. */
  banks?: Float32Array;
  /**
   * Its creeks, which the map has as lines only, down each of them: x, y and whether a line begins there,
   * `CREEK_STRIDE` numbers a point (river/creeks.ts).
   */
  creeks?: Float32Array;
  /** Public street feature ids; service/compound roads are deliberately absent. */
  peddlerStreetIds?: number[];
  /** Service street feature ids: only those have bays beside them, and from afar they aren't drawn. */
  serviceStreetIds?: number[];
  /** Planted ground, which only the plan of the lots (life/lots) reads; in such a city as well. */
  beds?: TilePoint[][][];
  /** Restricted walking/street identities, also inherited by derived sidewalks. */
  vendorRestrictedLineIds?: number[];
  /** Which of its lines are dirt roads (the pack's `streets.unpaved`), by `lineIds`. */
  dirtLineIds?: number[];
  /** And which are streets of concrete (`streets.concrete`). */
  concreteLineIds?: number[];
  /** Streets that nobody parks along, whatever their class. */
  openLineIds?: number[];
  /** Original population line per routing piece; splitting must not reshuffle spawn streams. */
  spawnGroups?: Uint32Array;
  /** Routing-only joins never contribute residents or consume population random streams. */
  navigationOnly?: Uint8Array;
  /** Lot boundaries and solid ground obstacles, including polygon holes. */
  areas?: LifeArea[];
  /** `areas` as buffers, in place of it between threads (life/areas.ts). */
  packedAreas?: PackedAreas;
  /** Interaction sites: x, y, kind (0 stop, 1 terminal, 2 shelter), mode bits, covered. */
  sites: Float32Array;
  /** Walking obstacles: polyline/polygon coordinates, start offsets and closed flags. */
  obstacles: Float32Array;
  obstacleStarts: Uint32Array;
  obstacleClosed: Uint8Array;
  /** Polyline vertices: x, y in tile units. */
  coords: Float32Array;
  /** The first vertex of each polyline, then one past the last vertex (length = lines + 1). */
  starts: Uint32Array;
  /** Each polyline's `LifeLine` kind. */
  kinds: Uint8Array;
  /** Each polyline's width in meters (roads' carriageways; 0 unknown). */
  widths: Float32Array;
  /** Vehicle flow relative to each way (-1, 0, 1); absent means two-way. */
  oneway?: Int8Array;
  /** Where birds gather: x, y in tile units. */
  roosts: Float32Array;
  /** Each roost's life/birds.ts `Habitat`, which picks the species that gather there. */
  roostHabitats: Uint8Array;
  /** Trees birds can land in: x, y pairs (tile units). */
  perches: Float32Array;
  /** Parking lots' stalls: x, y, then the heading (a unit vector), in tile units. */
  spots: Float32Array;
  /** Trucks that always stand in some yard, the same way (raster/sites.ts). */
  trucks?: Float32Array;
  /** Where trains stop: train stations' centers, x, y in tile units. */
  stations: Float32Array;
  /** Markets' centers, where street vendors gather: x, y in tile units. */
  markets: Float32Array;
  /** Streetlights along main roads: x, y (tile units), state, seed (life/lights.ts). */
  lamps: Float32Array;
  /** One byte per lamp: 1 for sourced plaza hardware (appears at furniture zoom). */
  lampSites?: Uint8Array;
  /** One byte per lamp head: which of `LAMP_STYLES`. */
  lampStyles?: Uint8Array;
  /** The street each lamp comes on with (power/wave.ts), a hash of its name; 0 where unknown. */
  lampStreets?: Uint32Array;
  /** Authored flags: x, y in tile units, design code (1 = PH). */
  flagpoles?: Float32Array;
  /** Floodlit landmarks: center x, y and radius (tile units; life/lights.ts `FLOOD_STRIDE`). */
  floods: Float32Array;
  /** Shops and markets, lit while open: center x, y, radius, early flag and `WallBox` (`SHOP_STRIDE`). */
  shops: Float32Array;
  /**
   * Places people gather at (`PLACE_STRIDE` floats each): center x, y (tile units), the place's
   * `placeCode`, its radius (tile units; 0 for a point), and 1 when it is a building (people
   * stand around it, not on it).
   */
  places: Float32Array;
  /** Compass heading per place; NaN keeps existing unsurveyed bench orientation. */
  seatBearings?: Float32Array;
  /** Owned burial centres: x, y, exactly representable 24-bit seed. */
  graves?: Float32Array;
  /** Owned cemetery centres: x, y, radius in tile units. */
  cemeteries?: Float32Array;
  /** Maximum-zoom fragments, including holes/buffers; absence of markers is tile-local. */
  cemeteryAreas?: { id: string; rings: TilePoint[][]; hasBurials: boolean }[];
  /** The same grounds in the tiles too coarse for graves (festive/undas/ground.ts). */
  graveyards?: { id: string; rings: TilePoint[][] }[];
  /** Worker-prepared safe fallback x/y/seed triples, including a computed-empty result. */
  memorialSites?: Float32Array;
  /** Fragment identity for each prepared fallback triple. */
  memorialFragments?: string[];
  /** Accepted worship-place ordinals and curated identities; structured-cloned, not transferred. */
  placeLandmarks?: [number, string][];
};

export type LifeArea = {
  /** Mapped stripe boundary for crossing decisions; `rings` retains the wider walking cut. */
  crossingStripes?: TilePoint[][];
  kind:
    | 'parking'
    | 'blocked'
    | 'vehicle-blocked'
    | 'carriageway'
    | 'crossing'
    | 'parking-exclusion'
    | 'peddler-exclusion'
    /** Woods and fields that no map has: they go on under the streets, where cars park and people sell. */
    | 'grove'
    | 'field';
  rings: TilePoint[][];
  water?: boolean;
  seating?: boolean;
  /** A parking lot of a mall or a big store. */
  mall?: boolean;
};

export const PLACE_STRIDE = 5;
export const SITE_STRIDE = 5;
export const SIGNAL_STRIDE = 6;

/** Signal/member coordinate matching allows two tile units of vector-tile quantization. */
export const TILE_QUANTIZATION_TOLERANCE = 2;
const VERTEX_COORD_OFFSET = 32768;
const VERTEX_COORD_RANGE = 65536;

/** Rounded, buffered tile coordinates use the same connection key in builders and simulation. */
export const vertexKey = (x: number, y: number) =>
  (Math.round(x) + VERTEX_COORD_OFFSET) * VERTEX_COORD_RANGE + Math.round(y) + VERTEX_COORD_OFFSET;

/** Accumulate shared road vertices without counting a line's own repeated vertices. */
export function sharedRoadVertexRecorder(
  coords: ArrayLike<number>,
  kinds: ArrayLike<number>,
  shared: Set<number>,
) {
  const owners = new Map<number, number>();
  return (vertex: number, line: number) => {
    if (kinds[line]! > LifeLine.roadMinor) return;
    const key = vertexKey(coords[vertex * 2]!, coords[vertex * 2 + 1]!);
    const owner = owners.get(key);
    if (owner === undefined) owners.set(key, line);
    else if (owner !== line) shared.add(key);
  };
}

/** A tile's own extent in tile units (raster/geometry.ts `EXTENT`). */
const TILE_EXTENT = 4096;
/** Whether a point is in its own tile, not in the buffer its neighbor owns. */
export const inTile = (p: { x: number; y: number }) =>
  p.x >= 0 && p.x < TILE_EXTENT && p.y >= 0 && p.y < TILE_EXTENT;

/** At most this many parking stalls per tile. */
export const MAX_TILE_SPOTS = 300;
/** Trees per tile birds can land in. */
export const MAX_TILE_PERCHES = 24;
/** Places per tile people gather at. */
export const MAX_TILE_PLACES = 40;
export const MAX_TILE_SHOPS = 150;

/** Full numeric world identity is retained separately from this compact visual seed. */
export function graveSeed(featureHash: number, x: number, y: number): number {
  let seed = Math.imul(featureHash ^ (x | 0) ^ Math.floor(x / 0x100000000), 0x85ebca6b);
  seed = Math.imul(seed ^ (y | 0) ^ Math.floor(y / 0x100000000), 0xc2b2ae35);
  return (seed ^ (seed >>> 16)) & 0xffffff;
}

/** Keep the same bounded set regardless of vector-tile feature traversal order. */
function shopEntry(entries: Map<string, number[]>, id: string, values: number[]) {
  if (entries.has(id)) return;
  if (entries.size >= MAX_TILE_SHOPS) {
    let last = '';
    for (const key of entries.keys()) if (key > last) last = key;
    if (id >= last) return;
    entries.delete(last);
  }
  entries.set(id, values);
}
/**
 * The trees that birds land in: `MAX_TILE_PERCHES` picked by where they stand, so from all over the
 * tile, and the same ones on every load whatever order the features come in. From west to east.
 */
const perchValues = (trees: readonly TilePoint[]) =>
  Float32Array.from(
    trees
      .map(({ x, y }) => ({ x, y, seed: graveSeed(0, x, y) }))
      .sort((a, b) => a.seed - b.seed || a.x - b.x || a.y - b.y)
      .slice(0, MAX_TILE_PERCHES)
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .flatMap(({ x, y }) => [x, y]),
  );
const shopValues = (entries: Map<string, number[]>) =>
  Float32Array.from(
    [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).flatMap(([, values]) => values),
  );

export class LifeBuilder {
  private graves = new Map<string, Map<number, Map<number, number[]>>>();
  private cemeteries: number[] = [];
  private cemeteryAreas: { id: string; rings: TilePoint[][] }[] = [];
  private graveyards: { id: string; rings: TilePoint[][] }[] = [];
  private burialParents = new Set<string>();
  private placeLandmarks: [number, string][] = [];
  private worshipIds: [number, string][] = [];
  private hospitals: NonNullable<LifeGeometry['hospitals']> = [];
  private fields = new FootprintBuilder<Omit<LifeField, 'rings'>>();
  private lawns = new FootprintBuilder<object>();
  private roofs = new FootprintBuilder<Omit<LifeRoof, 'rings'>>();

  hospital(id: string, p: TilePoint, radius: number) {
    this.hospitals.push({ id, x: p.x, y: p.y, radius });
  }
  field(id: string, kind: LifeField['kind'], rings: readonly (readonly TilePoint[])[]) {
    this.fields.add({ id, kind }, rings);
  }
  lawn(rings: readonly (readonly TilePoint[])[]) {
    this.lawns.add({}, rings);
  }
  private drying?: Float32Array;
  /** Call after the roads are split, and once every field is in. */
  placeDrying(tile: TileAddress) {
    if (!this.fields.length) return;
    const strips = dryingStrips(
      tile,
      {
        coords: this.coords,
        starts: [...this.starts, this.coords.length / 2],
        kinds: this.kinds,
        widths: this.widths,
        lineIds: this.lineIds,
      },
      unpackFootprints(this.fields.finish()),
    );
    if (strips.length) this.drying = strips;
  }
  private humps?: Float32Array;
  /** Call after the roads are split: a line keeps its number from then on. */
  placeHumps(tile: TileAddress, places: Omit<HumpPlaces, 'signals'>) {
    const signals: TilePoint[] = [];
    for (let i = 0; i < this.signals.length; i += SIGNAL_STRIDE)
      signals.push({ x: this.signals[i]!, y: this.signals[i + 1]! });
    const humps = humpSites(
      tile,
      {
        coords: this.coords,
        starts: [...this.starts, this.coords.length / 2],
        kinds: this.kinds,
        widths: this.widths,
        lineIds: this.lineIds,
      },
      { ...places, signals },
    );
    if (humps.length) this.humps = humps;
    return humps;
  }
  private roadTrees?: Float32Array;
  /** Call after the roads are split, too. */
  placeRoadTrees(trees: readonly TreeRecord[], unitMeters: number) {
    this.roadTrees = roadTrees(
      trees,
      {
        coords: this.coords,
        starts: [...this.starts, this.coords.length / 2],
        kinds: this.kinds,
        widths: this.widths,
      },
      unitMeters,
      TILE_EXTENT,
    );
  }
  roof(id: string, rings: readonly (readonly TilePoint[])[], anchor: TilePoint, height?: number) {
    this.roofs.add({ id, anchor: { ...anchor }, ...(height && { height }) }, rings);
  }

  grave(p: TilePoint, feature: string, seed: number, world = [Math.round(p.x), Math.round(p.y)]) {
    if (!inTile(p)) return;
    let columns = this.graves.get(feature);
    if (!columns) this.graves.set(feature, (columns = new Map<number, Map<number, number[]>>()));
    let rows = columns.get(world[0]!);
    if (!rows) columns.set(world[0]!, (rows = new Map<number, number[]>()));
    rows.set(world[1]!, [p.x, p.y, seed & 0xffffff]);
  }
  cemetery(p: TilePoint, radius: number) {
    if (inTile(p)) this.cemeteries.push(p.x, p.y, radius);
  }
  /** `coarse`: in a tile without graves. */
  cemeteryArea(id: string, rings: readonly (readonly TilePoint[])[], coarse = false) {
    const all = coarse ? this.graveyards : this.cemeteryAreas;
    all.push({ id, rings: rings.map((ring) => ring.map((p) => ({ ...p }))) });
  }
  burialParent(id: string) {
    this.burialParents.add(id);
  }
  private commerce = new Map<string, number[]>();
  commerceAt(p: TilePoint, id = `${p.x}/${p.y}`) {
    shopEntry(this.commerce, id, [p.x, p.y]);
  }
  private signals: number[] = [];
  private signalLayouts: (SignalLayout | undefined)[] = [];
  private signalSeeds: (number | undefined)[] = [];
  private signalStops: (SignalStops | undefined)[] = [];
  private signalIds: (string | undefined)[] = [];
  private controlledCrossings: ControlledCrossingAnchor[] = [];
  private signalMembers: TilePoint[][] = [];
  private spawnGroups?: number[];
  private navigationOnly: number[] = [];
  signal(
    p: TilePoint,
    radius: number,
    axisA: number,
    axisB: number,
    mapped: boolean,
    layout?: SignalLayout,
    metadata?: { id?: string; seed?: number; stops?: SignalStops; fallback?: boolean },
  ) {
    const previous = metadata?.id ? this.signalIds.indexOf(metadata.id) : -1;
    if (previous >= 0) {
      if (!metadata?.fallback)
        this.signals.splice(
          previous * SIGNAL_STRIDE,
          SIGNAL_STRIDE,
          p.x,
          p.y,
          radius,
          axisA,
          axisB,
          mapped ? 1 : 0,
        );
      return;
    }
    this.signals.push(p.x, p.y, radius, axisA, axisB, mapped ? 1 : 0);
    this.signalLayouts.push(layout);
    this.signalSeeds.push(metadata?.seed);
    this.signalStops.push(metadata?.stops);
    this.signalIds.push(metadata?.id);
  }
  controlledCrossing(anchor: ControlledCrossingAnchor) {
    this.controlledCrossings.push(anchor);
  }
  get crossingAnchors(): readonly ControlledCrossingAnchor[] {
    return this.controlledCrossings;
  }
  get roadPolygons(): readonly (readonly (readonly TilePoint[])[])[] {
    return this.areas.filter((area) => area.kind === 'carriageway').map((area) => area.rings);
  }
  private lineIds: number[] = [];
  private peddlerStreetIds?: Set<number>;
  peddlerStreet(id?: number) {
    this.peddlerStreetIds ??= new Set();
    if (id !== undefined) this.peddlerStreetIds.add(id >>> 0);
  }
  private serviceStreetIds?: Set<number>;
  serviceStreet(id?: number) {
    this.serviceStreetIds ??= new Set();
    if (id !== undefined) this.serviceStreetIds.add(id >>> 0);
  }
  private beds: TilePoint[][][] = [];
  bed(rings: readonly (readonly TilePoint[])[]) {
    this.beds.push(rings.map((ring) => ring.map((p) => ({ ...p }))));
  }
  private vendorRestrictedLineIds?: Set<number>;
  private dirtLineIds = new Set<number>();
  dirtRoad(id: number) {
    this.dirtLineIds.add(id >>> 0);
  }
  private concreteLineIds = new Set<number>();
  concreteStreet(id: number) {
    this.concreteLineIds.add(id >>> 0);
  }
  private openLineIds = new Set<number>();
  openStreet(id: number) {
    this.openLineIds.add(id >>> 0);
  }
  restrictVendors(id: number) {
    (this.vendorRestrictedLineIds ??= new Set()).add(id >>> 0);
  }
  private areas: LifeArea[] = [];
  private sites: number[] = [];
  private obstacles: number[] = [];
  private obstacleStarts: number[] = [];
  private obstacleClosed: number[] = [];

  site(p: TilePoint, kind: number, modes = 0, covered = false) {
    // Sites belong to one tile; its buffer must not duplicate reservations.
    if (!inTile(p) || this.sites.length >= 64 * SITE_STRIDE) return;
    this.sites.push(p.x, p.y, kind, modes, covered ? 1 : 0);
  }

  obstacle(points: readonly TilePoint[], closed: boolean) {
    if (points.length < 2) return;
    this.obstacleStarts.push(this.obstacles.length / 2);
    this.obstacleClosed.push(closed ? 1 : 0);
    for (const p of points) this.obstacles.push(p.x, p.y);
  }
  private creeks: number[] = [];
  /** A stream, or a river that is no more than its line. Nobody lives along it: it is no `line`. */
  creek(points: readonly TilePoint[]) {
    if (points.length < 2) return;
    points.forEach((p, i) => this.creeks.push(p.x, p.y, Number(!i)));
  }
  private coords: number[] = [];
  private starts: number[] = [];
  private kinds: number[] = [];
  private widths: number[] = [];
  private oneways: number[] = [];
  private roosts: number[] = [];
  private roostHabitats: number[] = [];
  private perches: TilePoint[] = [];
  private spots: number[] = [];
  private stations: number[] = [];
  private markets: number[] = [];
  private flagpoles: number[] = [];
  flagpole(p: TilePoint, design: number) {
    if (inTile(p)) this.flagpoles.push(p.x, p.y, design);
  }
  private lamps: number[] = [];
  private lampSites: number[] = [];
  private lampStyles: number[] = [];
  private lampStreets: number[] = [];
  private floods: number[] = [];
  private shops = new Map<string, number[]>();
  private places: number[] = [];
  private seatBearings: number[] = [];

  line(
    points: readonly TilePoint[],
    kind: LifeLine,
    width = 0,
    id = this.starts.length + 1,
    oneway: -1 | 0 | 1 = 0,
    navigationOnly = false,
  ) {
    if (points.length < 2) return;
    this.starts.push(this.coords.length / 2);
    this.kinds.push(kind);
    this.widths.push(width);
    this.oneways.push(oneway);
    this.lineIds.push(id);
    this.navigationOnly.push(Number(navigationOnly));
    this.spawnGroups?.push(this.kinds.length - 1);
    for (const p of points) this.coords.push(p.x, p.y);
  }

  private takeLines(groupPieces = false) {
    const source = {
      coords: this.coords,
      starts: [...this.starts, this.coords.length / 2],
      kinds: this.kinds,
      widths: this.widths,
      ids: this.lineIds,
      flows: this.oneways,
      groups: this.spawnGroups,
      navigationOnly: this.navigationOnly,
    };
    this.coords = [];
    this.starts = [];
    this.kinds = [];
    this.widths = [];
    this.lineIds = [];
    this.oneways = [];
    this.navigationOnly = [];
    this.spawnGroups = groupPieces || source.groups ? [] : undefined;
    const addPiece = (points: readonly TilePoint[], line: number) => {
      if (points.length < 2) return;
      this.line(
        points,
        source.kinds[line]! as LifeLine,
        source.widths[line],
        source.ids[line],
        source.flows[line] as -1 | 0 | 1,
        !!source.navigationOnly[line],
      );
      if (this.spawnGroups) this.spawnGroups[this.kinds.length - 1] = source.groups?.[line] ?? line;
    };
    return { ...source, addPiece };
  }

  get walkingLinesView() {
    return this.kinds.flatMap((kind, line) =>
      kind === LifeLine.path || kind === LifeLine.plaza
        ? [
            {
              line,
              kind,
              id: this.lineIds[line]!,
              navigationOnly: !!this.navigationOnly[line],
              points: Array.from(
                { length: (this.starts[line + 1] ?? this.coords.length / 2) - this.starts[line]! },
                (_, i) => ({
                  x: this.coords[(this.starts[line]! + i) * 2]!,
                  y: this.coords[(this.starts[line]! + i) * 2 + 1]!,
                }),
              ),
            },
          ]
        : [],
    );
  }
  get crossingCuts() {
    return this.areas.filter((a) => a.kind === 'crossing').map((a) => a.rings);
  }
  walkingObstacles(
    perMeter: number,
    strip: (a: TilePoint, b: TilePoint, halfWidth: number) => TilePoint[],
  ) {
    const polygons = this.areas.filter((a) => a.kind === 'blocked').map((a) => a.rings);
    for (let line = 0; line < this.obstacleClosed.length; line++) {
      const points = Array.from(
        {
          length:
            (this.obstacleStarts[line + 1] ?? this.obstacles.length / 2) -
            this.obstacleStarts[line]!,
        },
        (_, i) => ({
          x: this.obstacles[(this.obstacleStarts[line]! + i) * 2]!,
          y: this.obstacles[(this.obstacleStarts[line]! + i) * 2 + 1]!,
        }),
      );
      if (this.obstacleClosed[line]) polygons.push([points]);
      else
        for (let i = 1; i < points.length; i++)
          polygons.push([strip(points[i - 1]!, points[i]!, 0.15 * perMeter)]);
    }
    return polygons;
  }

  /** Retain contiguous source population groups while adding ordinary endpoint joins. */
  joinWalking(
    joins: ReadonlyMap<number, readonly { segment: number; t: number; point: TilePoint }[]>,
    connectors: readonly { points: TilePoint[]; id: number }[],
  ) {
    if (!joins.size && !connectors.length) return;
    const { coords, starts, kinds, addPiece } = this.takeLines(true);
    for (let line = 0; line < kinds.length; line++) {
      const lineJoins = joins.get(line);
      const ordered = lineJoins?.length
        ? lineJoins
            .map((join) => {
              if (join.t > 1e-8 && join.t < 1 - 1e-8) return join;
              const segment = join.segment + Number(join.t >= 1 - 1e-8);
              const v = starts[line]! + segment;
              return { segment, t: 0, point: { x: coords[v * 2]!, y: coords[v * 2 + 1]! } };
            })
            .sort((a, b) => a.segment - b.segment || a.t - b.t)
        : undefined;
      let nextJoin = 0;
      let piece: TilePoint[] = [];
      for (let v = starts[line]!; v < starts[line + 1]!; v++) {
        const p = { x: coords[v * 2]!, y: coords[v * 2 + 1]! };
        if (!piece.length || piece.at(-1)!.x !== p.x || piece.at(-1)!.y !== p.y) piece.push(p);
        while (ordered?.[nextJoin]?.segment === v - starts[line]!) {
          const join = ordered[nextJoin++]!;
          if (join.t <= 1e-8) {
            addPiece(piece, line);
            piece = [p];
            continue;
          }
          if (piece.at(-1)!.x !== join.point.x || piece.at(-1)!.y !== join.point.y)
            piece.push(join.point);
          addPiece(piece, line);
          piece = [join.point];
        }
      }
      addPiece(piece, line);
    }
    for (const connector of connectors)
      this.line(connector.points, LifeLine.path, 1, connector.id, 0, true);
  }

  /** Signal entrances must be routable endpoints, even when OSM keeps a way continuous. */
  splitSignalRoads(
    project: (position: [number, number]) => TilePoint,
    identify: (id: string) => number,
  ) {
    this.signalMembers = this.signalLayouts.map((layout) => layout?.members.map(project) ?? []);
    const members = this.signalLayouts
      .flatMap((layout) => layout?.arms ?? [])
      .map((arm) => ({ ...project(arm.junction), id: identify(arm.road_id) }));
    if (!members.length) return;
    const { coords, starts, kinds, ids, addPiece } = this.takeLines();
    for (let line = 0; line < kinds.length; line++) {
      const junctions = members.filter((m) => m.id === ids[line]);
      const original: TilePoint[] = [];
      for (let v = starts[line]!; v < starts[line + 1]!; v++) {
        const p = { x: coords[v * 2]!, y: coords[v * 2 + 1]! };
        const previous = original.at(-1);
        if (previous && kinds[line]! <= LifeLine.roadMinor) {
          const dx = p.x - previous.x,
            dy = p.y - previous.y;
          const length2 = dx * dx + dy * dy;
          // Simplification can remove a shared vertex from a straight way. Restore only
          // authoritative members on this exact road, within tile quantization error.
          const inserted = new Map<number, { point: TilePoint; t: number }>();
          for (const m of junctions) {
            const t = ((m.x - previous.x) * dx + (m.y - previous.y) * dy) / length2;
            if (t <= 0 || t >= 1 || !Number.isFinite(t)) continue;
            if (
              Math.hypot(m.x - previous.x, m.y - previous.y) <= TILE_QUANTIZATION_TOLERANCE ||
              Math.hypot(m.x - p.x, m.y - p.y) <= TILE_QUANTIZATION_TOLERANCE
            )
              continue;
            if (
              Math.hypot(m.x - previous.x - t * dx, m.y - previous.y - t * dy) >
              TILE_QUANTIZATION_TOLERANCE
            )
              continue;
            const point = { x: Math.round(m.x), y: Math.round(m.y) };
            inserted.set(vertexKey(point.x, point.y), { point, t });
          }
          original.push(
            ...[...inserted.values()].sort((a, b) => a.t - b.t).map((entry) => entry.point),
          );
        }
        original.push(p);
      }
      let points: TilePoint[] = [];
      for (const [v, p] of original.entries()) {
        points.push(p);
        if (
          kinds[line]! <= LifeLine.roadMinor &&
          points.length > 1 &&
          v < original.length - 1 &&
          junctions.some((m) => Math.hypot(m.x - p.x, m.y - p.y) <= TILE_QUANTIZATION_TOLERANCE)
        ) {
          addPiece(points, line);
          points = [p];
        }
      }
      addPiece(points, line);
    }
  }

  /**
   * Shared road vertices become endpoints so traffic can choose an exit at each junction.
   * Call splitSignalRoads first to initialize linked-member protection, even without local arms.
   */
  splitRoadJunctions(perMeter: number, signalClearanceM: number) {
    const splits = new Set<number>();
    const recordRoadVertex = sharedRoadVertexRecorder(this.coords, this.kinds, splits);
    const starts = [...this.starts, this.coords.length / 2];
    for (let line = 0; line < this.kinds.length; line++) {
      if (this.kinds[line]! > LifeLine.roadMinor) continue;
      for (let v = starts[line]!; v < starts[line + 1]!; v++) recordRoadVertex(v, line);
    }
    for (const key of splits) {
      const x = Math.floor(key / VERTEX_COORD_RANGE) - VERTEX_COORD_OFFSET;
      const y = (key % VERTEX_COORD_RANGE) - VERTEX_COORD_OFFSET;
      let protectedApproach = false;
      for (let s = 0; s < this.signals.length; s += SIGNAL_STRIDE) {
        const clearance =
          (signalClearanceM + this.signals[s + 2]!) * perMeter + TILE_QUANTIZATION_TOLERANCE;
        if (
          Math.hypot(x - this.signals[s]!, y - this.signals[s + 1]!) <= clearance ||
          this.signalMembers[s / SIGNAL_STRIDE]?.some(
            (p) => Math.hypot(x - p.x, y - p.y) <= clearance,
          )
        ) {
          protectedApproach = true;
          break;
        }
      }
      if (protectedApproach) splits.delete(key);
    }
    if (!splits.size) return;
    const { coords, kinds, addPiece } = this.takeLines(true);
    for (let line = 0; line < kinds.length; line++) {
      let points: TilePoint[] = [];
      let hasLength = false;
      for (let v = starts[line]!; v < starts[line + 1]!; v++) {
        const p = { x: coords[v * 2]!, y: coords[v * 2 + 1]! };
        const previous = points.at(-1);
        hasLength ||= !!previous && (previous.x !== p.x || previous.y !== p.y);
        points.push(p);
        const key = vertexKey(p.x, p.y);
        if (
          kinds[line]! <= LifeLine.roadMinor &&
          hasLength &&
          v < starts[line + 1]! - 1 &&
          splits.has(key) &&
          key !== vertexKey(coords[(v + 1) * 2]!, coords[(v + 1) * 2 + 1]!)
        ) {
          addPiece(points, line);
          points = [p];
          hasLength = false;
        }
      }
      addPiece(points, line);
    }
  }

  area(
    kind: LifeArea['kind'],
    rings: readonly (readonly TilePoint[])[],
    water = false,
    crossingStripes?: readonly (readonly TilePoint[])[],
    seating = false,
  ) {
    this.areas.push({
      kind,
      water,
      ...(seating && { seating }),
      rings: rings.map((r) => r.map((p) => ({ ...p }))),
      ...(crossingStripes && {
        crossingStripes: crossingStripes.map((r) => r.map((p) => ({ ...p }))),
      }),
    });
  }

  roost(p: TilePoint, habitat: Habitat = Habitat.park) {
    this.roosts.push(p.x, p.y);
    this.roostHabitats.push(habitat);
  }

  /** A tree birds can land in, if it is one of those the tile keeps (`perchValues`). */
  perch(p: TilePoint) {
    this.perches.push(p);
  }

  /** A parking stall at `p`, facing (`hx`, `hy`). Past `MAX_TILE_SPOTS`, dropped. */
  spot(p: TilePoint, hx: number, hy: number) {
    if (this.spots.length / 4 < MAX_TILE_SPOTS) this.spots.push(p.x, p.y, hx, hy);
  }

  /** A train station, where trains stop. */
  station(p: TilePoint) {
    this.stations.push(p.x, p.y);
  }

  /** A market (or mall), where street vendors gather. */
  market(p: TilePoint) {
    this.markets.push(p.x, p.y);
  }

  /** Streetlights (life/lights.ts `placeTileLamps`, `LAMP_STRIDE` floats each). */
  addLamps(
    values: readonly number[],
    site = false,
    style: LampStyle = 'streetlight',
    streets?: readonly number[],
  ) {
    for (const v of values) this.lamps.push(v);
    for (let i = 0; i < values.length / LAMP_STRIDE; i++) this.lampStreets.push(streets?.[i] ?? 0);
    for (let i = 0; i < values.length; i += LAMP_STRIDE) this.lampSites.push(site ? 1 : 0);
    for (let i = 0; i < values.length; i += LAMP_STRIDE)
      this.lampStyles.push(LAMP_STYLES.indexOf(style));
  }

  /** A floodlit landmark centered at `p`, `radius` tile units across. */
  flood(p: TilePoint, radius: number) {
    this.floods.push(p.x, p.y, radius);
  }

  /**
   * A shop or market centered at `p`, `radius` tile units across, lit while it is open; `early`
   * for one that keeps early hours, a bakery's (`shopHours`). Without a `box` of its own it stands
   * in one as large as that.
   */
  shop(p: TilePoint, radius: number, id = `${p.x}/${p.y}`, early = false, box?: WallBox) {
    if (!inTile(p)) return;
    const half = radius * Math.SQRT1_2;
    shopEntry(this.shops, id, [p.x, p.y, radius, early ? 1 : 0, ...(box ?? [p.x, p.y, half, 0, half])]); // prettier-ignore
  }

  /**
   * A place people gather at, centered at `p`, `radius` tile units across (0 for a point);
   * `building` when people stand around it rather than on it. Past `MAX_TILE_PLACES`, dropped.
   */
  place(
    p: TilePoint,
    kind: PlaceKind,
    radius: number,
    building = false,
    bearing = NaN,
    landmarkId?: string,
    featureId?: string,
  ) {
    if (this.places.length / PLACE_STRIDE >= MAX_TILE_PLACES) return;
    if (kind === 'worship' && landmarkId)
      this.placeLandmarks.push([this.places.length / PLACE_STRIDE, landmarkId]);
    if (kind === 'worship' && featureId)
      this.worshipIds.push([this.places.length / PLACE_STRIDE, featureId]);
    this.places.push(p.x, p.y, placeCode(kind), radius, building ? 1 : 0);
    this.seatBearings.push(bearing);
  }

  finish(): LifeGeometry {
    const graves = [...this.graves].flatMap(([feature, columns]) =>
      [...columns.values()].flatMap((rows) =>
        [...rows.values()].map((values) => ({ feature, values })),
      ),
    );
    graves.sort(
      (a, b) =>
        a.values[2]! - b.values[2]! ||
        a.values[0]! - b.values[0]! ||
        a.values[1]! - b.values[1]! ||
        (a.feature < b.feature ? -1 : a.feature > b.feature ? 1 : 0),
    );
    return {
      signals: Float32Array.from(this.signals),
      signalLayouts: this.signalLayouts,
      signalSeeds: this.signalSeeds,
      signalStops: this.signalStops,
      controlledCrossings: this.controlledCrossings,
      commerce: shopValues(this.commerce),
      lineIds: Uint32Array.from(this.lineIds),
      peddlerStreetIds: this.peddlerStreetIds && [...this.peddlerStreetIds],
      vendorRestrictedLineIds: this.vendorRestrictedLineIds && [...this.vendorRestrictedLineIds],
      spawnGroups: this.spawnGroups && Uint32Array.from(this.spawnGroups),
      navigationOnly: Uint8Array.from(this.navigationOnly),
      areas: this.areas,
      sites: Float32Array.from(this.sites),
      obstacles: Float32Array.from(this.obstacles),
      obstacleStarts: Uint32Array.from([...this.obstacleStarts, this.obstacles.length / 2]),
      obstacleClosed: Uint8Array.from(this.obstacleClosed),
      ...(this.creeks.length ? { creeks: Float32Array.from(this.creeks) } : {}),
      coords: Float32Array.from(this.coords),
      starts: Uint32Array.from([...this.starts, this.coords.length / 2]),
      kinds: Uint8Array.from(this.kinds),
      widths: Float32Array.from(this.widths),
      oneway: Int8Array.from(this.oneways),
      roosts: Float32Array.from(this.roosts),
      roostHabitats: Uint8Array.from(this.roostHabitats),
      perches: perchValues(this.perches),
      spots: Float32Array.from(this.spots),
      stations: Float32Array.from(this.stations),
      markets: Float32Array.from(this.markets),
      flagpoles: Float32Array.from(this.flagpoles),
      lamps: Float32Array.from(this.lamps),
      lampSites: Uint8Array.from(this.lampSites),
      lampStyles: Uint8Array.from(this.lampStyles),
      lampStreets: Uint32Array.from(this.lampStreets),
      floods: Float32Array.from(this.floods),
      shops: shopValues(this.shops),
      places: Float32Array.from(this.places),
      seatBearings: Float32Array.from(this.seatBearings),
      ...(graves.length && { graves: Float32Array.from(graves.flatMap(({ values }) => values)) }),
      ...(this.cemeteries.length && { cemeteries: Float32Array.from(this.cemeteries) }),
      ...(this.cemeteryAreas.length && {
        cemeteryAreas: this.cemeteryAreas.map((area) => ({
          ...area,
          hasBurials: this.burialParents.has(area.id),
        })),
      }),
      ...(this.graveyards.length && { graveyards: this.graveyards }),
      ...(this.placeLandmarks.length && { placeLandmarks: this.placeLandmarks }),
      ...(this.worshipIds.length && { worshipIds: this.worshipIds }),
      ...(this.hospitals.length && { hospitals: this.hospitals }),
      ...(this.serviceStreetIds && { serviceStreetIds: [...this.serviceStreetIds] }),
      ...(this.beds.length && { beds: this.beds }),
      ...(this.fields.length && { fields: this.fields.finish() }),
      ...(this.lawns.length && { lawns: this.lawns.finish() }),
      ...(this.dirtLineIds.size && { dirtLineIds: [...this.dirtLineIds] }),
      ...(this.concreteLineIds.size && { concreteLineIds: [...this.concreteLineIds] }),
      ...(this.openLineIds.size && { openLineIds: [...this.openLineIds] }),
      ...(this.drying && { drying: this.drying }),
      ...(this.humps && { humps: this.humps }),
      ...(this.roadTrees && { roadTrees: this.roadTrees }),
      ...(this.roofs.length && { roofs: this.roofs.finish() }),
    };
  }
}

export const lifeTransferables = (g: LifeGeometry): ArrayBuffer[] => [
  ...[g.fields, g.lawns, g.roofs].flatMap((p) =>
    p
      ? [
          p.coords.buffer as ArrayBuffer,
          p.ringStarts.buffer as ArrayBuffer,
          p.polygonStarts.buffer as ArrayBuffer,
        ]
      : [],
  ),
  ...(g.packedAreas ? areaTransferables(g.packedAreas) : []),
  ...(g.drying ? [g.drying.buffer as ArrayBuffer] : []),
  ...(g.trucks ? [g.trucks.buffer as ArrayBuffer] : []),
  ...(g.humps ? [g.humps.buffer as ArrayBuffer] : []),
  ...(g.joints ? [g.joints.buffer as ArrayBuffer] : []),
  ...(g.lots ? [g.lots.buffer as ArrayBuffer] : []),
  ...(g.roadTrees ? [g.roadTrees.buffer as ArrayBuffer] : []),
  ...(g.yards ? [g.yards.buffer as ArrayBuffer] : []),
  ...(g.banks ? [g.banks.buffer as ArrayBuffer] : []),
  ...(g.creeks ? [g.creeks.buffer as ArrayBuffer] : []),
  ...(g.memorialSites ? [g.memorialSites.buffer as ArrayBuffer] : []),
  ...(g.graves ? [g.graves.buffer as ArrayBuffer] : []),
  ...(g.cemeteries ? [g.cemeteries.buffer as ArrayBuffer] : []),
  ...(g.seasonalPayload instanceof Uint8Array ? [g.seasonalPayload.buffer as ArrayBuffer] : []),
  ...(g.flagpoles ? [g.flagpoles.buffer as ArrayBuffer] : []),
  ...(g.lampSites ? [g.lampSites.buffer as ArrayBuffer] : []),
  ...(g.lampStyles ? [g.lampStyles.buffer as ArrayBuffer] : []),
  ...(g.lampStreets ? [g.lampStreets.buffer as ArrayBuffer] : []),
  ...(g.seatBearings ? [g.seatBearings.buffer as ArrayBuffer] : []),
  ...(g.signals ? [g.signals.buffer as ArrayBuffer] : []),
  ...(g.commerce ? [g.commerce.buffer as ArrayBuffer] : []),
  ...(g.lineIds ? [g.lineIds.buffer as ArrayBuffer] : []),
  ...(g.spawnGroups ? [g.spawnGroups.buffer as ArrayBuffer] : []),
  ...(g.navigationOnly ? [g.navigationOnly.buffer as ArrayBuffer] : []),
  ...(g.oneway ? [g.oneway.buffer as ArrayBuffer] : []),
  g.sites.buffer as ArrayBuffer,
  g.obstacles.buffer as ArrayBuffer,
  g.obstacleStarts.buffer as ArrayBuffer,
  g.obstacleClosed.buffer as ArrayBuffer,
  g.coords.buffer as ArrayBuffer,
  g.starts.buffer as ArrayBuffer,
  g.kinds.buffer as ArrayBuffer,
  g.widths.buffer as ArrayBuffer,
  g.roosts.buffer as ArrayBuffer,
  g.roostHabitats.buffer as ArrayBuffer,
  g.perches.buffer as ArrayBuffer,
  g.spots.buffer as ArrayBuffer,
  g.stations.buffer as ArrayBuffer,
  g.markets.buffer as ArrayBuffer,
  g.lamps.buffer as ArrayBuffer,
  g.floods.buffer as ArrayBuffer,
  g.shops.buffer as ArrayBuffer,
  g.places.buffer as ArrayBuffer,
];
