/** Tile selection, the tile cache, and the client side of the tile worker. */
import type {
  BBox,
  OverlayCover,
  CameraState,
  CityHistory,
  Grounds,
  Promenades,
  Quarters,
} from '@atlas/shared';
import { project, TILE_SIZE, type Size } from './camera';
import { clamp } from './math';
import type { FeatureInfo, OldTreesHere, Planting, TileGeometry } from './raster/geometry';
import type { Heights } from './raster/heights';
import type { ResidentialSites } from './fireworks-sites';

/** `era`: the tile as it was in that year of the city's timeline (history/era.ts), else as it is. */
export type TileId = { z: number; x: number; y: number; era?: number };

export type TileHeader = {
  minZoom: number;
  maxZoom: number;
  /** Where the archive has data: [west, south, east, north]. */
  bounds: BBox;
};

/** What the pack knows of the city's streets by their ways (`streets` in it). */
export type StreetKinds = {
  unpaved?: string | undefined;
  concrete?: string | undefined;
  promenades?: Promenades | undefined;
};
export type WorkerRequest =
  | {
      type: 'init';
      url: string;
      fireworks?: boolean;
      fireworksActive?: boolean;
      memorials?: boolean;
      folklore?: boolean;
      harvest?: boolean;
      roosters?: boolean;
      lawns?: boolean;
      parking?: boolean;
      humps?: boolean;
    }
  | { type: 'fireworks'; active: boolean }
  /** The city's rivers fall and rise (raster/banks.ts), before any tile is asked for. */
  | { type: 'rivers' }
  /** Which of the city's roads are dirt, which are of concrete (`runtimeWays`) and which are promenades, before any tile is asked for. */
  | ({ type: 'surfaces' } & StreetKinds)
  /** How high some of its buildings really are (raster/heights.ts), before that as well. */
  | { type: 'heights'; heights: Heights }
  /** The share of its rivers' banks that has bamboo (raster/bank-trees.ts), before that as well. */
  | { type: 'bamboo'; share: number }
  /** What else is planted that no map has (raster/geometry.ts `Planting`), before that as well. */
  | { type: 'planting'; planting: Planting }
  /** Which of its trees are old giants (raster/old-trees.ts), before that as well. */
  | { type: 'old'; old: OldTreesHere }
  /** It has empty lots and empty houses (`climate.overgrowth`), before that as well. */
  | { type: 'overgrowth' }
  /** Where `<city>.quarters.json` is, before any tile is asked for. */
  | { type: 'quarters'; url: string }
  /** Where `<city>.greens.pmtiles` is, before that as well. */
  | { type: 'greens'; url: string }
  /** An archive that adds to the city's own, and where it has anything, before that as well; one message each. */
  | { type: 'overlay'; url: string; cover: OverlayCover }
  /** Where `<city>.roofs.json` is, before any tile is asked for. */
  | { type: 'roofs'; url: string }
  /** Where `<city>.grounds.json` is and what it covers, before that as well. */
  | { type: 'grounds'; url: string; boxes: readonly BBox[] }
  /** The city's past, before any tile of another year is asked for. */
  | { type: 'history'; history: CityHistory }
  | ({ type: 'tile' | 'residential'; key: string } & TileId);

export type WorkerResponse =
  | { type: 'header'; header: TileHeader }
  | { type: 'quarters'; quarters: Quarters }
  | { type: 'grounds'; grounds: Grounds }
  | {
      type: 'tile';
      key: string;
      geometry: TileGeometry | null;
      newFeatures: FeatureInfo[];
      /** Time to decode and triangulate the tile (0 when the archive has none). */
      decodeMs?: number;
      /** What another archive adds to it didn't come: it is worth asking for once more. */
      partial?: boolean;
    }
  | { type: 'error'; key: string | null; message: string };

export type ResidentialResponse = {
  type: 'residential';
  key: string;
  sites: ResidentialSites;
  newFeatures: FeatureInfo[];
};

export const tileKey = ({ z, x, y, era }: TileId) =>
  era === undefined ? `${z}/${x}/${y}` : `${era}@${z}/${x}/${y}`;

export const parentOf = (tile: TileId): TileId => ({
  ...tile,
  z: tile.z - 1,
  x: tile.x >> 1,
  y: tile.y >> 1,
});

/** Tile zoom for a camera zoom: the archive's nearest level, overzoomed past its max. */
export const tileZoom = (zoom: number, header: Pick<TileHeader, 'minZoom' | 'maxZoom'>) =>
  clamp(Math.floor(zoom), header.minZoom, header.maxZoom);

/** The tile containing a point at tile zoom `z`. */
function tileAt(lng: number, lat: number, z: number): [number, number] {
  const [x, y] = project(lng, lat, z);
  const n = 2 ** z;
  return [clamp(Math.floor(x / TILE_SIZE), 0, n - 1), clamp(Math.floor(y / TILE_SIZE), 0, n - 1)];
}

export const RESIDENTIAL_ZOOM = 12;
export const RESIDENTIAL_TILE_LIMIT = 16;
/** Bounded building coverage for a cold coarse view; include its center and spread remaining requests. */
export function residentialCoverageTiles(
  camera: CameraState,
  size: Size,
  header: TileHeader,
): TileId[] {
  const z = clamp(RESIDENTIAL_ZOOM, header.minZoom, header.maxZoom);
  const [cx, cy] = project(camera.lng, camera.lat, z);
  const scale = 2 ** (z - camera.zoom);
  const [west, south, east, north] = header.bounds;
  const [ax, ay] = tileAt(west, north, z),
    [bx, by] = tileAt(east, south, z);
  const x0 = Math.max(ax, Math.floor((cx - (size.width * scale) / 2) / TILE_SIZE));
  const x1 = Math.min(bx, Math.floor((cx + (size.width * scale) / 2) / TILE_SIZE));
  const y0 = Math.max(ay, Math.floor((cy - (size.height * scale) / 2) / TILE_SIZE));
  const y1 = Math.min(by, Math.floor((cy + (size.height * scale) / 2) / TILE_SIZE));
  if (x0 > x1 || y0 > y1) return [];
  const tiles: TileId[] = [];
  const nx = Math.min(4, x1 - x0 + 1),
    ny = Math.min(4, y1 - y0 + 1);
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++)
      tiles.push({
        z,
        x: x0 + Math.floor(((x + 0.5) * (x1 - x0 + 1)) / nx),
        y: y0 + Math.floor(((y + 0.5) * (y1 - y0 + 1)) / ny),
      });
  const center = {
    z,
    x: clamp(Math.floor(cx / TILE_SIZE), x0, x1),
    y: clamp(Math.floor(cy / TILE_SIZE), y0, y1),
  };
  if (!tiles.some((tile) => tile.x === center.x && tile.y === center.y)) tiles.push(center);
  const distance = (tile: TileId) =>
    (tile.x + 0.5 - cx / TILE_SIZE) ** 2 + (tile.y + 0.5 - cy / TILE_SIZE) ** 2;
  return tiles.sort((a, b) => distance(a) - distance(b)).slice(0, RESIDENTIAL_TILE_LIMIT);
}

/**
 * Tiles covering a `size` (CSS px) view plus `margin` tiles on each side, limited to where the
 * archive has data, nearest to the center first.
 */
export function viewTiles(
  camera: CameraState,
  size: Size,
  header: TileHeader,
  margin = 1,
): TileId[] {
  const z = tileZoom(camera.zoom, header);
  const tileSize = TILE_SIZE * 2 ** (camera.zoom - z);
  const [cx, cy] = project(camera.lng, camera.lat, camera.zoom);
  const [west, south, east, north] = header.bounds;
  const [dx0, dy0] = tileAt(west, north, z);
  const [dx1, dy1] = tileAt(east, south, z);

  const x0 = Math.max(dx0, Math.floor((cx - size.width / 2) / tileSize) - margin);
  const x1 = Math.min(dx1, Math.floor((cx + size.width / 2) / tileSize) + margin);
  const y0 = Math.max(dy0, Math.floor((cy - size.height / 2) / tileSize) - margin);
  const y1 = Math.min(dy1, Math.floor((cy + size.height / 2) / tileSize) + margin);

  const tiles: TileId[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push({ z, x, y });
  const [ccx, ccy] = [cx / tileSize, cy / tileSize];
  const dist = (t: TileId) => (t.x + 0.5 - ccx) ** 2 + (t.y + 0.5 - ccy) ** 2;
  return tiles.sort((a, b) => dist(a) - dist(b));
}

/** The nearest ancestor (down to `minZoom`) for which `has` is true. */
/** The tile at zoom `z` (at most the tile's own) that contains `tile`. */
export function ancestorAt(tile: TileId, z: number): TileId {
  if (z >= tile.z) return tile;
  const shift = tile.z - z;
  return { ...tile, z, x: Math.floor(tile.x / 2 ** shift), y: Math.floor(tile.y / 2 ** shift) };
}

export function findAncestor(
  tile: TileId,
  minZoom: number,
  has: (key: string) => boolean,
): TileId | null {
  for (let t = parentOf(tile); t.z >= minZoom; t = parentOf(t)) {
    if (has(tileKey(t))) return t;
  }
  return null;
}

/** Least-recently-used cache. `onEvict` releases whatever the value holds (e.g. GL buffers). */
export class LruCache<V> {
  private readonly map = new Map<string, V>();

  constructor(
    private readonly capacity: number,
    private readonly onEvict: (value: V) => void = () => {},
  ) {}

  get size() {
    return this.map.size;
  }

  has(key: string) {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  set(key: string, value: V) {
    const old = this.map.get(key);
    if (old !== undefined) this.onEvict(old);
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.capacity) {
      const [oldest, evicted] = this.map.entries().next().value as [string, V];
      this.map.delete(oldest);
      this.onEvict(evicted);
    }
  }

  clear() {
    for (const value of this.map.values()) this.onEvict(value);
    this.map.clear();
  }
}

export type TileSourceHandlers = {
  header: (header: TileHeader) => void;
  /** `geometry` is null when the archive has no tile there. */
  tile: (key: string, geometry: TileGeometry | null, partial?: boolean) => void;
  /** `key` is the tile that failed, or null for archive-level errors. */
  error: (message: string, key: string | null) => void;
  residential?: (key: string, sites: ResidentialSites) => void;
};

/** How many recent tile decodes `decodeMsAverage` covers. */
const DECODE_SAMPLES = 50;

/** At most this many tile requests are at the worker at once; the rest wait their turn. */
export const MAX_IN_FLIGHT = 6;

/**
 * Who wants a tile: the region's coarser tiles go before the view's own. The year the timeline is
 * about to show goes before the rest of the one it leaves.
 */
const GROUPS = ['region', 'era', 'view', 'fireworks'] as const;
export type RequestGroup = (typeof GROUPS)[number];
const requestKey = (tile: TileId, group: RequestGroup) =>
  group === 'fireworks' ? `residential/${tileKey(tile)}` : tileKey(tile);

/**
 * Tile requests: at most `max` at the worker at once, the rest queued in the order they are
 * wanted. Each group's queue is replaced whenever it is wanted again, so tiles the view has
 * moved past (the zooms a fly-to passes through) are dropped before they are asked for.
 */
export class RequestQueue {
  private readonly inFlight = new Set<string>();
  private readonly queues: Record<RequestGroup, TileId[]> = {
    region: [],
    view: [],
    era: [],
    fireworks: [],
  };

  constructor(
    private readonly send: (tile: TileId, key: string, group: RequestGroup) => void,
    private readonly max = MAX_IN_FLIGHT,
  ) {}

  /** The tiles `group` needs now, most wanted first: they replace its queue. */
  want(tiles: readonly TileId[], group: RequestGroup) {
    this.queues[group] = tiles.filter((t) => !this.inFlight.has(requestKey(t, group)));
    this.pump();
  }

  /** The worker answered for `key` (a tile or an error): the next one can go. */
  done(key: string) {
    if (this.inFlight.delete(key)) this.pump();
  }

  /** Whether `key` is queued or at the worker. */
  has(key: string) {
    return (
      this.inFlight.has(key) ||
      GROUPS.some((group) => this.queues[group].some((t) => requestKey(t, group) === key))
    );
  }

  /** Requests queued or at the worker. */
  get size() {
    return GROUPS.reduce((sum, group) => sum + this.queues[group].length, this.inFlight.size);
  }

  private pump() {
    while (this.inFlight.size < this.max) {
      const group = GROUPS.find((group) => this.queues[group].length > 0);
      if (!group) return;
      const tile = this.queues[group].shift();
      if (!tile) return;
      const key = requestKey(tile, group);
      if (this.inFlight.has(key)) continue;
      this.inFlight.add(key);
      this.send(tile, key, group);
    }
  }
}

/** Requests tiles from the worker and tracks the feature id strings it registers. */
export class TileSource {
  /** Features by index - 1 (the id buffer stores the index; 0 = none). */
  private readonly features: FeatureInfo[] = [];
  /** Feature id string → index. */
  private readonly indices = new Map<string, number>();
  /** Indices of loaded heritage features, in load order. */
  private readonly heritageIndices: number[] = [];
  /** Indices of loaded curated landmarks and heritage sites, in load order. */
  private readonly notableIndices: number[] = [];
  private readonly requests: RequestQueue;
  private readonly worker: Worker;
  /** Decode times of the most recent tiles, for `decodeMsAverage`. */
  private readonly decodeTimes: number[] = [];
  private fireworksActive: boolean;
  /** What kind of place each part of the city is, once that is known. */
  quarters: Quarters | undefined;
  /** Its golf course and ponds that no map has, once those are. */
  grounds: Grounds | undefined;

  constructor(
    url: string,
    handlers: TileSourceHandlers,
    private readonly fireworks = false,
    active = false,
    memorials = false,
    folklore = false,
    harvest = false,
    roosters = false,
    lawns = false,
    parking = false,
    humps = false,
  ) {
    this.fireworksActive = fireworks && active;
    this.requests = new RequestQueue((tile, key, group) =>
      this.post({ type: group === 'fireworks' ? 'residential' : 'tile', key, ...tile }),
    );
    this.worker = new Worker(new URL('./tiles.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse | ResidentialResponse>) => {
      const message = event.data;
      if (message.type === 'header') {
        handlers.header(message.header);
      } else if (message.type === 'quarters') {
        this.quarters = message.quarters;
      } else if (message.type === 'grounds') {
        this.grounds = message.grounds;
      } else if (message.type === 'tile' || message.type === 'residential') {
        this.requests.done(message.key);
        if (message.type === 'tile' && message.decodeMs !== undefined) {
          this.decodeTimes.push(message.decodeMs);
          if (this.decodeTimes.length > DECODE_SAMPLES) this.decodeTimes.shift();
        }
        for (const info of message.newFeatures) {
          this.features.push(info);
          this.indices.set(info.id, this.features.length);
          if (info.heritage) this.heritageIndices.push(this.features.length);
          if (info.notable) this.notableIndices.push(this.features.length);
        }
        if (message.type === 'tile') handlers.tile(message.key, message.geometry, message.partial);
        else handlers.residential?.(message.key, message.sites);
      } else {
        handlers.error(message.message, message.key);
        if (message.key) this.requests.done(message.key);
      }
    };
    this.post({
      type: 'init',
      url,
      fireworks,
      fireworksActive: this.fireworksActive,
      ...(memorials && { memorials }),
      ...(folklore && { folklore }),
      ...(harvest && { harvest }),
      ...(roosters && { roosters }),
      ...(lawns && { lawns }),
      ...(parking && { parking }),
      ...(humps && { humps }),
    });
  }

  setFireworksActive(active: boolean) {
    active &&= this.fireworks;
    if (active === this.fireworksActive) return;
    this.fireworksActive = active;
    this.post({ type: 'fireworks', active });
  }

  /** Has the tiles from now on bring what their rivers bare and cover. */
  setRivers() {
    this.post({ type: 'rivers' });
  }

  /** Has the tiles from now on tell its dirt roads, its concrete streets and its promenades apart. */
  setSurfaces(kinds: StreetKinds) {
    this.post({ type: 'surfaces', ...kinds });
  }

  /** Has them give some buildings another height than the archive does. */
  setHeights(heights: Heights) {
    this.post({ type: 'heights', heights });
  }

  /** Has them let some of the city's trees have grown old. */
  setOldTrees(old: OldTreesHere) {
    this.post({ type: 'old', old });
  }
  /** Has them bring the bamboo along so much of the rivers' banks. */
  setBamboo(share: number) {
    this.post({ type: 'bamboo', share });
  }

  /** Has them find the empty lots, and the houses that nobody lives in. */
  setOvergrowth() {
    this.post({ type: 'overgrowth' });
  }

  /** Has them plant what no map has along its creeks, streets and yards. */
  setPlanting(planting: Planting) {
    this.post({ type: 'planting', planting });
  }

  /** Has them look by the kind of quarter they are in. */
  setQuarters(url: string) {
    this.post({ type: 'quarters', url });
  }

  /** Has them show the woods, grass and fields that no map has. */
  setGreens(url: string) {
    this.post({ type: 'greens', url });
  }
  /** Has them take in what another archive adds to the city's own. */
  addOverlay(url: string, cover: OverlayCover) {
    this.post({ type: 'overlay', url, cover });
  }
  /** Has them give their roofs the colors that were measured. */
  setRoofs(url: string) {
    this.post({ type: 'roofs', url });
  }

  /** Has them show its golf course and ponds that no map has. */
  setGrounds(url: string, boxes: readonly BBox[]) {
    this.post({ type: 'grounds', url, boxes });
  }

  setHistory(history: CityHistory) {
    this.post({ type: 'history', history });
  }

  /** The feature at an id-buffer index, if its tile has loaded. */
  feature(index: number): FeatureInfo | undefined {
    return index > 0 ? this.features[index - 1] : undefined;
  }

  /** A feature id's index in the id buffer, or 0 if no loaded tile has it yet. */
  indexOf(id: string): number {
    return this.indices.get(id) ?? 0;
  }

  /** Id-buffer indices of the heritage features loaded so far. */
  get heritage(): readonly number[] {
    return this.heritageIndices;
  }

  /** Id-buffer indices of the curated landmarks and heritage sites loaded so far. */
  get notable(): readonly number[] {
    return this.notableIndices;
  }

  /** A loaded feature by its id. */
  featureById(id: string): FeatureInfo | undefined {
    return this.feature(this.indexOf(id));
  }

  isPending(key: string) {
    return this.requests.has(key);
  }

  /** Tiles wanted and not yet answered: queued, or at the worker. */
  get pendingCount() {
    return this.requests.size;
  }

  /** Mean decode time of the last tiles decoded, in ms (0 before any). */
  get decodeMsAverage() {
    const n = this.decodeTimes.length;
    return n === 0 ? 0 : this.decodeTimes.reduce((a, b) => a + b, 0) / n;
  }

  /** The tiles `group` needs now, most wanted first (`RequestQueue.want`). */
  want(tiles: readonly TileId[], group: RequestGroup) {
    this.requests.want(tiles, group);
  }

  destroy() {
    this.worker.terminate();
  }

  private post(request: WorkerRequest) {
    this.worker.postMessage(request);
  }
}
