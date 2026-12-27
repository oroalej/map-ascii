/**
 * Tile worker: fetches tiles from the PMTiles archive (HTTP range requests), decodes them, and
 * converts them to typed arrays for the cell pass, off the main thread.
 */
import {
  groundsFrom,
  readQuarters,
  readRoofColors,
  unpackRoofColors,
  waysOf,
  type BBox,
  type Grounds,
  type Quarters,
  type RoofColors,
  type TileAddress,
} from '@atlas/shared';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { archiveSource } from './range-cache';
import {
  buildTileGeometry,
  buildResidentialSites,
  createIdRegistry,
  transferables,
  type OldTreesHere,
  type Planting,
} from './raster/geometry';
import type { WorkerRequest, WorkerResponse, ResidentialResponse } from './tiles';
import { createGreens, GREENS, type GreensSource } from './raster/greens';
import { createOverlay, MISSED, overlaid, type Layers, type Overlay } from './raster/overlay';
import { mayHold, withGrounds } from './raster/grounds';
import { withHeights } from './raster/heights';
import { withRows } from './raster/rows';
import { SITES, withSites } from './raster/sites';
import { prepareMemorialSites } from './life/seasonal-candles';
import { packAreas } from './life/areas';
import { placeChickens } from './life/chicken-yards';
import { createEraTiles, type EraTiles } from './history/era';

// The package compiles with the DOM lib, where `self` is a Window; this file runs in a worker.
const scope = self as unknown as {
  postMessage(message: WorkerResponse | ResidentialResponse, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

let archive: PMTiles | undefined;
let maxZoom: number | undefined;
let fireworks = false;
let fireworksActive = false;
let memorials = false;
let folklore = false;
let harvest = false;
let roosters = false;
let parking = false;
let rivers = false;
let lawns = false;
let unpaved: ReadonlySet<string> | undefined;
let concrete: ReadonlySet<string> | undefined;
let promenades: ReadonlyMap<string, number> | undefined;
let heights: ReadonlyMap<string, number> | undefined;
let humps = false;
let bamboo = 0;
let overgrowth = false;
let planting: Planting | undefined;
let old: OldTreesHere | undefined;
/** What kind of place each part of the city is, once it is known; tiles wait for it, but no longer than this, ms. */
const QUARTERS_WAIT = 4000;
let quarters: Promise<Quarters | undefined> | undefined;
/**
 * Its golf course and ponds that no map has: fetched with the first tile that some of them may lie in,
 * and those tiles wait as long for them.
 */
let grounds: { url: string; boxes: readonly BBox[] } | undefined;
let laidOut: Promise<Grounds | undefined> | undefined;
function groundsAt(tile: TileAddress): Promise<Grounds | undefined> | undefined {
  if (!grounds || !mayHold(grounds.boxes, tile)) return undefined;
  laidOut ??= awaited(grounds.url, groundsFrom).then((of) => {
    if (of) scope.postMessage({ type: 'grounds', grounds: of });
    return of;
  });
  return laidOut;
}
/** The woods, grass and fields that no map has. */
let greens: GreensSource | undefined;
/** Archives that add to the city's own. */
const overlays: Overlay[] = [];
/** What color its roofs are, waited for in the same way. */
let roofColors: Promise<RoofColors | undefined> | undefined;
let eras: EraTiles | undefined;
/** The first year whose tiles are today's, less what came later; before it nothing is known of the quarters. */
let mapFrom = -Infinity;
const registry = createIdRegistry();

/** A file that the tiles wait for, or nothing where it fails or takes too long. */
const awaited = <T>(url: string, read: (data: unknown) => T | undefined) =>
  fetch(url, { signal: AbortSignal.timeout(QUARTERS_WAIT) })
    .then((response) => (response.ok ? response.json() : undefined))
    .then(read)
    .catch(() => undefined);

async function handle(request: WorkerRequest) {
  if (request.type === 'init') {
    fireworks = request.fireworks === true;
    memorials = request.memorials === true;
    folklore = request.folklore === true;
    harvest = request.harvest === true;
    roosters = request.roosters === true;
    lawns = request.lawns === true;
    humps = request.humps === true;
    parking = request.parking === true;
    fireworksActive = fireworks && request.fireworksActive === true;
    archive = new PMTiles(archiveSource(request.url));
    const h = await archive.getHeader();
    maxZoom = h.maxZoom;
    scope.postMessage({
      type: 'header',
      header: {
        minZoom: h.minZoom,
        maxZoom: h.maxZoom,
        bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat],
      },
    });
    return;
  }
  if (request.type === 'fireworks') {
    fireworksActive = fireworks && request.active;
    return;
  }
  if (request.type === 'rivers') {
    rivers = true;
    return;
  }
  if (request.type === 'surfaces') {
    unpaved = request.unpaved === undefined ? undefined : waysOf(request.unpaved);
    concrete = request.concrete === undefined ? undefined : waysOf(request.concrete);
    promenades = request.promenades && new Map(Object.entries(request.promenades));
    return;
  }
  if (request.type === 'heights') {
    heights = new Map(Object.entries(request.heights));
    return;
  }
  if (request.type === 'bamboo') {
    bamboo = request.share;
    return;
  }
  if (request.type === 'overgrowth') {
    overgrowth = true;
    return;
  }
  if (request.type === 'planting') {
    planting = request.planting;
    return;
  }
  if (request.type === 'old') {
    old = request.old;
    return;
  }
  if (request.type === 'quarters') {
    // Without it, or when it is long in coming, all of the city looks like one of its towns.
    quarters = awaited(request.url, readQuarters);
    const of = await quarters;
    if (of) scope.postMessage({ type: 'quarters', quarters: of });
    return;
  }
  if (request.type === 'grounds') {
    grounds = request;
    return;
  }
  if (request.type === 'greens') {
    greens = createGreens(request.url);
    return;
  }
  if (request.type === 'overlay') {
    overlays.push(createOverlay(request.url, request.cover));
    return;
  }
  if (request.type === 'roofs') {
    // Without it they are of any color that such roofs have.
    roofColors = awaited(request.url, (data) => readRoofColors(unpackRoofColors(data)));
    return;
  }
  if (request.type === 'history') {
    eras = createEraTiles(request.history);
    mapFrom = request.history.mapFrom;
    return;
  }
  const { key, z, x, y, era } = request;
  if (!archive) throw new Error('tile requested before init');
  /** Before today's map: little is known of it but where its streets and houses stood. */
  const past = era !== undefined && era < mapFrom;
  const [response, parts, colors, grown, laid, ...more] = await Promise.all([
    archive.getZxy(z, x, y),
    quarters,
    roofColors,
    // Seen by satellites of today, and so in the few years that the map goes back.
    request.type === 'residential' || past ? undefined : greens?.({ z, x, y }),
    request.type === 'residential' || past ? undefined : groundsAt({ z, x, y }),
    ...overlays.map((overlay) => overlay({ z, x, y })),
  ]);
  const added = more.filter((layers) => layers !== undefined && layers !== MISSED);
  const partial = more.includes(MISSED);
  // Another year has ground of its own where the archive has none, and so has what grows in the country.
  if (!response && !grown && !added.length && era === undefined) {
    scope.postMessage(
      request.type === 'residential'
        ? { type: 'residential', key, sites: new Float64Array(), newFeatures: [] }
        : { type: 'tile', key, geometry: null, newFeatures: [], partial },
    );
    return;
  }
  const start = performance.now();
  const read: Layers = response
    ? new VectorTile(new PbfReader(new Uint8Array(response.data))).layers
    : {};
  // The houses of long ago stand where today's do, but weren't as high.
  const own = heights && !past ? withHeights(read, heights) : read;
  const present = added.reduce(overlaid, own);
  const dated =
    era !== undefined && eras && maxZoom !== undefined
      ? eras.layers(present, { z, x, y }, era, maxZoom)
      : present;
  const layers = withRows(dated, present[SITES], { z, x, y });
  if (request.type === 'residential') {
    const sites = fireworks
      ? buildResidentialSites(layers, registry, { z, x, y })
      : new Float64Array();
    scope.postMessage({ type: 'residential', key, sites, newFeatures: registry.takeNew() }, [
      sites.buffer as ArrayBuffer,
    ]);
    return;
  }
  // First, so what somebody has traced there wins from a park or a field of the same height under it.
  const { layers: all, trucks } = withSites(grown ? { [GREENS]: grown, ...layers } : layers, {
    z,
    x,
    y,
  });
  const geometry = buildTileGeometry(
    laid ? withGrounds(all, laid, { z, x, y }, era) : all,
    registry,
    { z, x, y },
    maxZoom,
    fireworksActive,
    folklore,
    harvest,
    rivers,
    lawns,
    parking,
    bamboo,
    humps,
    unpaved,
    past ? false : parts,
    // Nobody knows which trees stood in the country round the town of long ago.
    past ? undefined : old,
    era !== undefined ? present : undefined,
    !past,
    overgrowth,
    // Its streets and yards of then are not known either; its creeks ran there all along.
    past ? { creeks: planting?.creeks } : planting,
    past ? undefined : concrete,
    past ? undefined : colors,
    past ? undefined : promenades,
  );
  if (memorials && z === maxZoom) prepareMemorialSites({ z, x, y }, geometry.life);
  if (roosters && z === maxZoom) placeChickens({ z, x, y }, geometry.life);
  if (trucks) geometry.life.trucks = trucks;
  packAreas(geometry.life);
  const decodeMs = performance.now() - start;
  scope.postMessage(
    { type: 'tile', key, geometry, newFeatures: registry.takeNew(), decodeMs, partial },
    transferables(geometry),
  );
}

scope.onmessage = (event) => {
  const request = event.data;
  handle(request).catch((err: unknown) => {
    scope.postMessage({
      type: 'error',
      key: 'key' in request ? request.key : null,
      message: err instanceof Error ? err.message : String(err),
    });
  });
};
