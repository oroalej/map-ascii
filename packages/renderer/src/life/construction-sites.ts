/**
 * Where a new building goes up, and how far it is on a day (SPEC.md §4 "Street works"). As with road
 * repairs, each of the finest tiles decides alone, from the day and its own place, so every visitor
 * finds the same sites in the same state. It takes open land beside a public street: nothing the map
 * has there, no wall, street, water, tree, lawn, field, or ground of a school, a church, a park or a
 * season's carnival.
 */
import {
  carnivalRing,
  lngLatToTile,
  TILE_EXTENT,
  tileToLngLat,
  type ProcessionRoute,
} from '@atlas/shared';
import type { TileId } from '../tiles';
import { YARD_STRIDE } from './chicken-yards';
import { complete } from './cooperate';
import {
  inTile,
  installationRecords,
  LifeLine,
  PLACE_STRIDE,
  SITE_STRIDE,
  unpackFootprints,
} from './geometry';
import { eventGroundBounds, groundForRoute } from './ground-events';
import { bodyCorners, PolygonIndex, segmentBody, type Body, type Point } from './occupancy';
import { between, hashString, random, sample } from './random';
import type { TileLife } from './simulate';

export const SITES = {
  /** The tile zoom that decides: the archive's finest. In coarser ones nobody builds. */
  tileZoom: 16,
  /** How many days a building takes, unless the pack says: half a year, about a floor a month. */
  days: 180,
  /** What is fenced off, along the street and away from it, m, and how far it is from the curb. */
  lot: [28, 23],
  curb: 2.6,
  /** How far everything else is from the fence at least, m; and from a line of each kind, more. */
  room: 1,
  beside: { street: 1.3, path: 1, track: 6, water: 3 },
  /** Round where people wait for a ride or gather, or chickens are kept, m, if it is only a point. */
  about: 4,
  /** Between two places looked at along a street, m, and how much is done in one go. */
  every: 4,
  breath: { things: 200, looks: 120 },
  /** The building, along the street and away from it, m, and how many storeys it gets. */
  long: [17, 22],
  deep: [12.5, 14.5],
  storeys: [3, 4],
} as const;

export type BuildingSite = {
  /** Its tile, its turn there, and its place. */
  id: string;
  seed: number;
  /** The middle of what is fenced off, in the tile's units. */
  x: number;
  y: number;
  /** Along the street, which is on the left: x east and y south. */
  hx: number;
  hy: number;
  /** The building, m, and its storeys. */
  long: number;
  deep: number;
  storeys: number;
  /** What it takes of its ground where that is not `SITES.lot`, m, and that its roof is a flat one. */
  lot?: readonly [number, number];
  flat?: true;
};

const SALT = 0x6b1d9e35;
/** Raw hashes of neighboring tiles lie close together: never use one as it is. */
const seedOf = (value: string) => Math.floor(random(hashString(value) ^ SALT)() * 0x1_0000_0000);

/**
 * The even spread below counts from this day on, and this is how far it was then: however long a
 * building takes, those of that day are where they are and as far as they are.
 */
const START = { day: 20_811, at: 148.65 } as const;

/**
 * Which buildings a tile has on a day, the oldest first, and how many days ago each was begun. All
 * tiles draw from one even spread (Roberts' R2 sequence) that moves on by a little each day: so there
 * are as many at any time as `share` says, next to each other they are at different stages, and when
 * one is done another begins elsewhere.
 *
 * So a tile is never at more than one. But for a day that lies ahead of the real one, `since`, what
 * gets finished between the two still stands: there may be several if they take only a few weeks.
 */
export function buildsOn(
  { x, y }: { x: number; y: number },
  day: number,
  share: number,
  days: number = SITES.days,
  since = day,
) {
  const spread = x * 0.7548776662466927 + y * 0.5698402909980532 + START.at,
    // From the first day of one to the first day of the next.
    apart = days / share,
    gone = day - START.day;
  const found: { turn: number; age: number }[] = [];
  for (let turn = Math.ceil(spread + gone / apart); ; turn--) {
    // In whole days from its first, so that it is a day older each day, whatever the rounding.
    const age = gone + Math.floor((spread - turn) * apart);
    if (age >= days + day - since) return found.reverse();
    if (age >= 0) found.push({ turn, age });
  }
}

/** A stretch of a street with open land on one side of it, and where the middle of a lot may be. */
type Frontage = { seed: number; hx: number; hy: number; places: Point[] };

/** A lot with its middle there, and what is kept clear round it, m. */
const lotAt = (at: Point, hx: number, hy: number): Body => {
  const [long, deep] = SITES.lot;
  return { ...at, hx, hy, length: long + 2 * SITES.room, width: deep + 2 * SITES.room };
};

/** Where a place on the map, [lng, lat], is in a tile, m. */
const metersIn = (tile: TileId, perMeter: number, at: readonly [number, number]): Point => {
  const { x, y } = lngLatToTile(tile, ...at);
  return { x: x / perMeter, y: y / perMeter };
};

/** All that is in the way of a site in a tile, m. */
function* taken({ tile, geo, perMeter }: TileLife): Generator<void, PolygonIndex, void> {
  const index = new PolygonIndex();
  const { beside, breath, about } = SITES;
  let things = 0;
  const metric = ({ x, y }: Point) => ({ x: x / perMeter, y: y / perMeter });
  const vertex = (coords: Float32Array, v: number) =>
    metric({ x: coords[v * 2]!, y: coords[v * 2 + 1]! });
  const strip = (a: Point, b: Point, width: number) =>
    index.add([bodyCorners({ ...segmentBody(a, b), width })]);
  /** A square with its middle there. */
  const round = ({ x, y }: Point, reach: number) =>
    strip({ x: x - reach, y }, { x: x + reach, y }, 2 * reach);
  // Mapped grass is a lawn, a playing field or a village green: it has its use as it is.
  for (const { rings } of [...(geo.areas ?? []), ...unpackFootprints(geo.lawns)]) {
    index.add([rings[0]!.map(metric)]);
    if (++things % breath.things === 0) yield;
  }
  for (const [line, kind] of geo.kinds.entries()) {
    const width = geo.widths[line]!;
    const wide =
      kind <= LifeLine.roadMinor
        ? width + 2 * beside.street
        : kind === LifeLine.river || kind === LifeLine.canal
          ? width + 2 * beside.water
          : 2 * (kind === LifeLine.rail || kind === LifeLine.siding ? beside.track : beside.path);
    for (let v = geo.starts[line]! + 1; v < geo.starts[line + 1]!; v++) {
      strip(vertex(geo.coords, v - 1), vertex(geo.coords, v), wide);
      if (++things % breath.things === 0) yield;
    }
  }
  for (let line = 0; line < geo.obstacleStarts.length - 1; line++)
    for (let v = geo.obstacleStarts[line]! + 1; v < geo.obstacleStarts[line + 1]!; v++) {
      strip(vertex(geo.obstacles, v - 1), vertex(geo.obstacles, v), 0.01);
      if (++things % breath.things === 0) yield;
    }
  const points = (coords: Float32Array | undefined, stride: number) => {
    for (let i = 0; i < (coords?.length ?? 0); i += stride) {
      const p = vertex(coords!, i / 2);
      strip(p, p, 0.01);
      round(p, about);
    }
  };
  points(geo.sites, SITE_STRIDE);
  points(geo.places, PLACE_STRIDE);
  points(geo.flagpoles, 3);
  points(geo.yards, YARD_STRIDE);
  yield;
  // Where a season has its carnival or its tree, on every day: visitors can look at any season.
  for (const record of installationRecords(geo)) {
    const there = (at: readonly [number, number]) => metersIn(tile, perMeter, at);
    if (record.kind === 'carnival') index.add([carnivalRing(record).map(there)]);
    else round(there(record.at), record.radius_m);
  }
  return index;
}

/**
 * The streets where the city holds its events, which are left alone on every day: visitors can play
 * them.
 */
function eventStreets({ tile, perMeter }: TileLife, routes: readonly ProcessionRoute[]) {
  const index = new PolygonIndex();
  const [west, north] = tileToLngLat(tile, { x: 0, y: 0 }),
    [east, south] = tileToLngLat(tile, { x: TILE_EXTENT, y: TILE_EXTENT });
  for (const ground of routes.map(groundForRoute)) {
    const [w, s, e, n] = eventGroundBounds(ground);
    if (w > east || e < west || s > north || n < south) continue;
    for (const ring of ground.regions) index.add([ring.map((at) => metersIn(tile, perMeter, at))]);
  }
  return index;
}

const found = new WeakMap<TileLife['geo'], readonly Frontage[]>();
/**
 * Finds every piece of open land beside a public street in a tile, in a shuffled order. It takes
 * some tens of milliseconds, so it stops for a breath now and then. The city's events may load after
 * the tile, so they are for `sitesOn` to look at.
 */
export function* lookForLand(life: TileLife): Generator<void, readonly Frontage[], void> {
  const { geo, perMeter } = life;
  const saved = found.get(geo);
  if (saved) return saved;
  const { lot, curb, every, breath } = SITES;
  const streets = new Set(geo.peddlerStreetIds);
  const lines = [...geo.kinds.keys()].filter(
    (line) =>
      geo.kinds[line]! <= LifeLine.roadMinor &&
      streets.has(geo.lineIds?.[line] ?? -1) &&
      !geo.navigationOnly?.[line],
  );
  const frontages: Frontage[] = [];
  if (lines.length) {
    const index = yield* taken(life);
    let looks = 0;
    for (const line of lines)
      for (let v = geo.starts[line]! + 1; v < geo.starts[line + 1]!; v++) {
        const [ax, ay, bx, by] = [-2, -1, 0, 1].map((at) => geo.coords[v * 2 + at]! / perMeter);
        const far = Math.hypot(bx! - ax!, by! - ay!);
        for (const side of [1, -1]) {
          const [hx, hy] = [((bx! - ax!) / far) * side, ((by! - ay!) / far) * side];
          const off = geo.widths[line]! / 2 + curb + lot[1] / 2;
          let frontage: Frontage | undefined;
          for (let along = every / 2; along < far; along += every) {
            if (++looks % breath.looks === 0) yield;
            const at = {
              x: ax! + ((bx! - ax!) / far) * along - hy * off,
              y: ay! + ((by! - ay!) / far) * along + hx * off,
            };
            const land = lotAt(at, hx, hy);
            const units = ({ x, y }: Point) => ({ x: x * perMeter, y: y * perMeter });
            if (!bodyCorners(land).every((corner) => inTile(units(corner))) || index.hits([land])) {
              frontage = undefined;
              continue;
            }
            if (!frontage) {
              const id = `${geo.lineIds![line]}/${Math.round(at.x)}/${Math.round(at.y)}`;
              frontages.push((frontage = { seed: seedOf(id), hx, hy, places: [] }));
            }
            frontage.places.push(units(at));
          }
        }
      }
  }
  frontages.sort((a, b) => a.seed - b.seed || a.places[0]!.x - b.places[0]!.x);
  found.set(geo, frontages);
  return frontages;
}

/** What is in the way of the buildings of a tile, and those that have their place, one after another. */
type Ground = {
  routes: readonly ProcessionRoute[];
  events: PolygonIndex;
  /** The turn of the first of them; there may be no land for one. */
  first: number;
  sites: (BuildingSite | undefined)[];
  lots: PolygonIndex;
};
const grounds = new WeakMap<TileLife['geo'], Ground>();
/** Whether all is known of a tile that its sites depend on: then those of any day are there at once. */
export const groundKnown = ({ geo }: TileLife, routes: readonly ProcessionRoute[]) =>
  grounds.get(geo)?.routes === routes;

/** The place of a tile's next building, by its turn. */
function siteFor(
  { tile, perMeter }: TileLife,
  turn: number,
  all: readonly Frontage[],
  { events, lots }: Ground,
): BuildingSite | undefined {
  // From one piece of land to the next, and back again when it has been to all of them.
  const first = turn + (seedOf(`${tile.x}/${tile.y}`) & 1023),
    from = (start: number) => all.map((_, i) => all[(start + i) % all.length]!);
  const seed = seedOf(`${turn}/${tile.x}/${tile.y}`),
    own = (tag: number) => sample(seed, 0, tag);
  // Out of the way of an event it goes far along that order: the next site begins just after it.
  for (const land of [...from(first).slice(0, 1), ...from(first + (all.length >> 1))]) {
    const { hx, hy, places } = land,
      start = Math.floor(own(1) * places.length);
    const lot = ({ x, y }: Point) => lotAt({ x: x / perMeter, y: y / perMeter }, hx, hy);
    const place = places
      .map((_, i) => places[(start + i) % places.length]!)
      .find((at) => !events.hits([lot(at)]) && !lots.hits([lot(at)]));
    if (!place) continue;
    lots.add([bodyCorners(lot(place))]);
    const [least, most] = SITES.storeys;
    return {
      id: `construction/${turn}/${tile.x}/${tile.y}`,
      ...{ seed, ...place, hx, hy },
      long: between(own.bind(undefined, 2), SITES.long),
      deep: between(own.bind(undefined, 3), SITES.deep),
      storeys: least + Math.floor(own(4) * (most - least + 1)),
    };
  }
  return;
}

/**
 * The sites of a tile on a day, the oldest first, as far as there is land for them; `since` is the
 * real day, where the other lies ahead of it (`buildsOn`). Whatever stands on the real day is in its
 * place on every day ahead: of two, the later one keeps off the earlier. Events move only one that
 * would be in their way, so whoever has them later finds all others where they were.
 */
export function sitesOn(
  life: TileLife,
  day: number,
  { share, days }: { share: number; days?: number },
  routes: readonly ProcessionRoute[],
  since = day,
): { site: BuildingSite; age: number }[] {
  const { tile, geo } = life;
  const builds = tile.z === SITES.tileZoom ? buildsOn(tile, day, share, days, since) : [];
  if (!builds.length) return [];
  const all = complete(lookForLand(life)),
    { turn: first } = builds[0]!;
  let ground = grounds.get(geo);
  if (ground?.routes !== routes || ground.first !== first) {
    const events = ground?.routes === routes ? ground.events : eventStreets(life, routes);
    ground = { routes, events, first, sites: [], lots: new PolygonIndex() };
    grounds.set(geo, ground);
  }
  const { sites } = ground;
  while (sites.length < builds.length) sites.push(siteFor(life, first + sites.length, all, ground));
  return builds.flatMap(({ age }, i) => (sites[i] ? [{ site: sites[i], age }] : []));
}
