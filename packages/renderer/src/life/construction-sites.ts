/**
 * Where a new building goes up, and how far it is on a day (SPEC.md §4 "Street works"). As with road
 * repairs, each of the finest tiles decides alone, from the day and its own place, so every visitor
 * finds the same sites in the same state. It takes open land beside a public street: nothing the map
 * has there, no wall, street, water, tree, field, or ground of a school, a church or a park.
 */
import { lngLatToTile, type ProcessionRoute } from '@atlas/shared';
import { YARD_STRIDE } from './chicken-yards';
import { complete } from './cooperate';
import { inTile, LifeLine, PLACE_STRIDE, SITE_STRIDE, unpackFootprints } from './geometry';
import { groundForRoute } from './ground-events';
import { bodyCorners, PolygonIndex, segmentBody, type Body, type Point } from './occupancy';
import { between, hashString, random, sample } from './random';
import type { TileLife } from './simulate';

export const SITES = {
  /** The tile zoom that decides: the archive's finest. In coarser ones nobody builds. */
  tileZoom: 16,
  /** How many days a building takes, unless the pack says. */
  days: 35,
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
};

const SALT = 0x6b1d9e35;
/** Raw hashes of neighboring tiles lie close together: never use one as it is. */
const seedOf = (value: string) => Math.floor(random(hashString(value) ^ SALT)() * 0x1_0000_0000);

/**
 * Which building a tile is at on a day, and since how many days, if there is one. All tiles draw from
 * one even spread (Roberts' R2 sequence) that moves on by a little each day: so there are as many at
 * any time as `share` says, next to each other they are at different stages, and when one is done
 * another begins elsewhere.
 */
export function buildsOn(
  { x, y }: { x: number; y: number },
  day: number,
  share: number,
  days: number = SITES.days,
) {
  const at = x * 0.7548776662466927 + y * 0.5698402909980532 + (day * share) / days;
  const turn = Math.floor(at),
    age = Math.floor(((at - turn) / share) * days);
  return age < days ? { turn, age } : undefined;
}

/** A stretch of a street with open land on one side of it, and where the middle of a lot may be. */
type Frontage = { seed: number; hx: number; hy: number; places: Point[] };

/** All that is in the way of a site in a tile, m. */
function* taken(
  { tile, geo, perMeter }: TileLife,
  routes: readonly ProcessionRoute[],
): Generator<void, PolygonIndex, void> {
  const index = new PolygonIndex();
  const { beside, breath, about } = SITES;
  let things = 0;
  const metric = ({ x, y }: Point) => ({ x: x / perMeter, y: y / perMeter });
  const vertex = (coords: Float32Array, v: number) =>
    metric({ x: coords[v * 2]!, y: coords[v * 2 + 1]! });
  const strip = (a: Point, b: Point, width: number) =>
    index.add([bodyCorners({ ...segmentBody(a, b), width })]);
  // Mapped grass is a lawn, a playing field or a village green: it has its use as it is.
  for (const { rings } of [...(geo.areas ?? []), ...unpackFootprints(geo.fields)]) {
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
      strip({ x: p.x - about, y: p.y }, { x: p.x + about, y: p.y }, 2 * about);
    }
  };
  points(geo.sites, SITE_STRIDE);
  points(geo.places, PLACE_STRIDE);
  points(geo.flagpoles, 3);
  points(geo.yards, YARD_STRIDE);
  yield;
  // Streets where the city holds its events are left alone on every day: visitors can play them.
  for (const route of routes)
    for (const ring of groundForRoute(route).regions) {
      const points = ring.map((at) => metric(lngLatToTile(tile, ...at)));
      index.add([points]);
      if (++things % breath.things === 0) yield;
    }
  return index;
}

type Found = { routes: readonly ProcessionRoute[]; frontages: readonly Frontage[] };
const found = new WeakMap<TileLife['geo'], Found>();
/**
 * Finds every piece of open land beside a public street in a tile, in a shuffled order. It takes
 * some tens of milliseconds, so it stops for a breath now and then.
 */
export function* lookForLand(
  life: TileLife,
  routes: readonly ProcessionRoute[],
): Generator<void, readonly Frontage[], void> {
  const { geo, perMeter } = life;
  const saved = found.get(geo);
  if (saved?.routes === routes) return saved.frontages;
  const { lot, curb, room, every, breath } = SITES;
  const streets = new Set(geo.peddlerStreetIds);
  const lines = [...geo.kinds.keys()].filter(
    (line) =>
      geo.kinds[line]! <= LifeLine.roadMinor &&
      streets.has(geo.lineIds?.[line] ?? -1) &&
      !geo.navigationOnly?.[line],
  );
  const frontages: Frontage[] = [];
  if (lines.length) {
    const index = yield* taken(life, routes);
    let looks = 0;
    const [long, deep] = lot;
    for (const line of lines)
      for (let v = geo.starts[line]! + 1; v < geo.starts[line + 1]!; v++) {
        const [ax, ay, bx, by] = [-2, -1, 0, 1].map((at) => geo.coords[v * 2 + at]! / perMeter);
        const far = Math.hypot(bx! - ax!, by! - ay!);
        for (const side of [1, -1]) {
          const [hx, hy] = [((bx! - ax!) / far) * side, ((by! - ay!) / far) * side];
          const off = geo.widths[line]! / 2 + curb + deep / 2;
          let frontage: Frontage | undefined;
          for (let along = every / 2; along < far; along += every) {
            if (++looks % breath.looks === 0) yield;
            const at = {
              x: ax! + ((bx! - ax!) / far) * along - hy * off,
              y: ay! + ((by! - ay!) / far) * along + hx * off,
            };
            const land: Body = { ...at, hx, hy, length: long + 2 * room, width: deep + 2 * room };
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
  found.set(geo, { routes, frontages });
  return frontages;
}

/** The site of a tile on a day, if it has one and there is any land for it. */
export function siteOn(
  life: TileLife,
  day: number,
  { share, days }: { share: number; days?: number },
  routes: readonly ProcessionRoute[],
): { site: BuildingSite; age: number } | undefined {
  const { tile } = life;
  const at = tile.z === SITES.tileZoom ? buildsOn(tile, day, share, days) : undefined;
  if (!at) return;
  const all = complete(lookForLand(life, routes)),
    // From one piece of land to the next, and back again when it has been to all of them.
    land = all[(at.turn + (seedOf(`${tile.x}/${tile.y}`) & 1023)) % all.length];
  if (!land) return;
  const seed = seedOf(`${at.turn}/${tile.x}/${tile.y}`),
    own = (tag: number) => sample(seed, 0, tag);
  const { hx, hy, places } = land,
    { x, y } = places[Math.floor(own(1) * places.length)]!;
  const [least, most] = SITES.storeys;
  return {
    age: at.age,
    site: {
      id: `construction/${at.turn}/${tile.x}/${tile.y}`,
      ...{ seed, x, y, hx, hy },
      long: between(own.bind(undefined, 2), SITES.long),
      deep: between(own.bind(undefined, 3), SITES.deep),
      storeys: least + Math.floor(own(4) * (most - least + 1)),
    },
  };
}
