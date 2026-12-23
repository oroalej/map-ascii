/**
 * Where people feed pigeons (wildlife/pigeons.ts): an open round of paving, park or lawn near a
 * monument or a fountain. What the tiles know of the ground picks it, the map at hand or not, so a
 * plaza has the same one whichever way the visitor comes; what is on screen then rules out those that
 * are not what they seemed.
 */
import { localMetricProjection, pointInPolygon } from '@atlas/shared';
import { classId, type RenderClass } from '../classes';
import type { ClassRead } from '../in-view';
import { areasOf } from '../life/areas';
import { sample } from '../life/exhaust';
import { inTile, PLACE_CODES, PLACE_STRIDE, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { carriageways } from '../life/terrain';
import { cellHash } from '../glyphs/select';
import {
  EXTENT,
  lngLatToTile,
  metersPerUnit,
  tileToLngLat,
  type TilePoint,
} from '../raster/tile-space';
import type { LngLat } from './scene';

export const PLAZA = {
  /** The round is so wide, m from its middle, and this much further to a street, a wall or water. */
  radius: 4.2,
  beside: 0.3,
  /** How far its middle is from the monument, m. */
  off: [8, 25],
  /** Monuments this close to each other, m, stand in one plaza. */
  apart: 60,
  /** The share of the plazas where somebody feeds them. */
  share: 2 / 3,
  /** How many rounds are looked at beside all of them. */
  tries: 240,
  /** More room than this round one, m, makes it no better. */
  room: 9,
  /** So much of what is seen of it has to be paving, park or lawn, and not just bare ground. */
  laid: 0.6,
} as const;
const KINDS: ReadonlySet<number> = new Set(
  (['monument', 'fountain'] as const).map((kind) => PLACE_CODES.indexOf(kind)),
);

const idsOf = (names: readonly RenderClass[]): ReadonlySet<number> => new Set(names.map(classId));
const LAID = idsOf(['paving', 'park', 'grass']);
/** What may be among it: a path, a bench, or the line of a boundary, which says nothing of its ground. */
const AMONG: ReadonlySet<number> = new Set([
  0,
  ...idsOf(['terrain', 'path', 'furniture', 'admin_city', 'admin_subdivision']),
]);
/** Where a round is looked at, m east and south of its middle: denser towards its rim. */
const SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  ...[
    [1.5, 5],
    [3, 8],
    [PLAZA.radius, 12],
    [PLAZA.radius + PLAZA.beside, 12],
  ].flatMap(([far, count]) =>
    Array.from({ length: count! }, (_, i) => {
      const way = (2 * Math.PI * i) / count!;
      return [Math.cos(way) * far!, Math.sin(way) * far!] as const;
    }),
  ),
];

/** A monument or a fountain, always known by the same number. */
type Place = { seed: number; at: LngLat };
const places = new WeakMap<LifeGeometry, readonly Place[]>();
function placesOf({ tile, life }: LifeTile): readonly Place[] {
  let found = places.get(life);
  if (found) return found;
  const all: Place[] = [];
  for (let i = 0; i < life.places.length; i += PLACE_STRIDE) {
    const at = { x: life.places[i]!, y: life.places[i + 1]! };
    if (!KINDS.has(life.places[i + 2]!) || !inTile(at)) continue;
    const [x, y] = [tile.x * EXTENT + at.x, tile.y * EXTENT + at.y].map(Math.round);
    all.push({ seed: cellHash(x!, y!), at: tileToLngLat(tile, at) });
  }
  places.set(life, (found = all));
  return found;
}

export type Plaza = Place & {
  /** All its monuments, itself first. */
  among: readonly LngLat[];
  /** The rounds that are open by what the tiles know, the best first; and from how many tiles. */
  rounds?: readonly LngLat[];
  tiles: number;
  /** How many of those the ground on screen has ruled out so far. */
  ruled: number;
};

const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection([...a]).to(b));

type Wall = readonly (readonly [number, number])[][];
/**
 * Everything within so many meters that nobody stands on, by meters east and north of a place: walls,
 * their edges, four numbers each, and disks.
 */
function wallsNear(at: LngLat, tiles: readonly LifeTile[], far: number) {
  const walls: Wall[] = [],
    edges: number[] = [],
    disks: [x: number, y: number, radius: number][] = [];
  for (const { tile, life } of tiles) {
    const per = metersPerUnit(tile);
    const from = lngLatToTile(tile, ...at);
    /** That box in the tile's own units: most of the thousand areas of a tile are nowhere near. */
    const reach = far / per;
    const [west, east] = [from.x - reach, from.x + reach],
      [north, south] = [from.y - reach, from.y + reach];
    const add = (rings: readonly (readonly TilePoint[])[]) => {
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const { x, y } of rings[0] ?? []) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
      if (left > east || right < west || top > south || bottom < north) return;
      const wall = rings.map((ring) =>
        ring.map(({ x, y }) => [(x - from.x) * per, (from.y - y) * per] as const),
      );
      walls.push(wall);
      for (const ring of wall)
        ring.forEach(([ax, ay], i) => {
          const [bx, by] = ring[(i + 1) % ring.length]!;
          // Not one that runs past, out of reach.
          if (Math.max(ax, bx) < -far || Math.min(ax, bx) > far) return;
          if (Math.max(ay, by) >= -far && Math.min(ay, by) <= far) edges.push(ax, ay, bx, by);
        });
    };
    const areas = areasOf(life) ?? [];
    let drives = false;
    for (const { kind, rings } of areas) {
      drives ||= kind === 'carriageway';
      // Where no cart may stand is still open ground: parks and paving are among it.
      if (kind !== 'peddler-exclusion') add(rings);
    }
    // Where the tile has no streets as areas, they are as wide as their lines say.
    if (!drives && life.kinds) carriageways({ ...life, areas: [] }, 1 / per).forEach(add);
    // What is put up there for a season has its place all year.
    const { to } = localMetricProjection([...at]);
    for (const record of [...(life.seasonalTrees ?? []), ...(life.seasonalRides ?? [])]) {
      const [x, y] = to(record.at);
      const radius =
        record.kind === 'carnival' ? Math.hypot(...record.size_m) / 2 : record.radius_m;
      if (Math.hypot(x, y) < far + radius) disks.push([x, y, radius]);
    }
  }
  return { walls, edges, disks };
}
/** How far it is from there to any of it, m, up to `PLAZA.room`; 0 inside, and where that is too near. */
function roomAt(
  x: number,
  y: number,
  { walls, edges, disks }: ReturnType<typeof wallsNear>,
): number {
  const least = (PLAZA.radius + PLAZA.beside) ** 2;
  let room: number = PLAZA.room ** 2;
  // Plain numbers: this goes over a million of them for a plaza with a few monuments.
  for (let i = 0; i < edges.length; i += 4) {
    const ax = edges[i]! - x,
      ay = edges[i + 1]! - y;
    const dx = edges[i + 2]! - x - ax,
      dy = edges[i + 3]! - y - ay;
    const long = dx * dx + dy * dy;
    let along = long && -(ax * dx + ay * dy) / long;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const offX = ax + dx * along,
      offY = ay + dy * along;
    const off = offX * offX + offY * offY;
    if (off < least) return 0;
    if (off < room) room = off;
  }
  room = Math.sqrt(room);
  for (const [dx, dy, radius] of disks) room = Math.min(room, Math.hypot(dx - x, dy - y) - radius);
  if (room < PLAZA.radius + PLAZA.beside) return 0;
  return walls.some((wall) => pointInPolygon([x, y], wall)) ? 0 : room;
}
/** The open rounds of a plaza, the best first: those with the most room, but not always just those. */
function roundsOf({ seed, among, at }: Plaza, tiles: readonly LifeTile[]): LngLat[] {
  const { to, from } = localMetricProjection([...at]);
  const [least, most] = PLAZA.off;
  const middles = among.map((place) => to(place));
  const reach = Math.max(...middles.map((middle) => Math.hypot(...middle))) + most + PLAZA.room;
  const walls = wallsNear(at, tiles, reach);
  const rounds: { at: LngLat; good: number }[] = [];
  const tries = Math.ceil(PLAZA.tries / middles.length);
  middles.forEach(([x0, y0], place) => {
    for (let i = 0; i < tries; i++) {
      const own = place * tries + i;
      const far = Math.sqrt(least ** 2 + (most ** 2 - least ** 2) * ((i + 0.5) / tries));
      const way = 2 * Math.PI * sample(seed, 0, 231) + i * 2.399963;
      const [x, y] = [x0 + Math.cos(way) * far, y0 + Math.sin(way) * far];
      // Not right beside another of them.
      if (middles.some(([mx, my]) => Math.hypot(mx - x, my - y) < least)) continue;
      const room = roomAt(x, y, walls);
      if (room) rounds.push({ at: from([x, y]), good: room + 2 * sample(seed, own, 232) });
    }
  });
  return rounds.sort((a, b) => b.good - a.good).map((round) => round.at);
}

/** Whether what is on screen of a round is what it should be; so it is as long as nobody can tell. */
export function suits(at: LngLat, read: ClassRead | undefined): boolean {
  if (!read) return true;
  const { texels, left, top, width, height } = read;
  const [col, row] = read.toCell(...at);
  const [right, down] = read.toCell(...localMetricProjection([...at]).from([100, -100]));
  let [seen, laid] = [0, 0];
  for (const [east, south] of SPOTS) {
    const x = Math.floor(col + (east * (right - col)) / 100) - left,
      y = Math.floor(row + (south * (down - row)) / 100) - top;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const cls = texels[4 * (y * width + x)]!;
    if (LAID.has(cls)) laid++;
    else if (!AMONG.has(cls)) return false;
    seen++;
  }
  return seen < SPOTS.length / 3 || laid >= PLAZA.laid * seen;
}

/** The plazas of the tiles on screen where somebody feeds pigeons. */
export class Plazas {
  private tiles: readonly LifeTile[] | undefined;
  private readonly known = new Map<number, Plaza>();
  all: readonly Plaza[] = [];

  update(tiles: readonly LifeTile[]) {
    if (tiles === this.tiles) return;
    this.tiles = tiles;
    // What was ruled out may have been another year's house.
    for (const plaza of this.known.values()) plaza.ruled = 0;
    const every = tiles.flatMap(placesOf);
    this.all = every.flatMap((place) => {
      const { seed, at } = place;
      const others = every.filter((other) => other !== place && apart(at, other.at) < PLAZA.apart);
      // Of those that stand together one speaks for all.
      if (others.some((other) => other.seed < seed) || sample(seed, 0, 230) >= PLAZA.share)
        return [];
      const among = [at, ...others.map((other) => other.at)];
      const known = this.known.get(seed);
      if (known?.among.length === among.length) return [known];
      const plaza: Plaza = { ...place, among, tiles: 0, ruled: 0 };
      this.known.set(seed, plaza);
      return [plaza];
    });
  }

  /**
   * The middle of its round, if it has one: the best that nothing on screen speaks against. Where it
   * is taken for good, somebody has to remember it: a look at more of the ground may tell otherwise.
   */
  roundOf(plaza: Plaza, read: ClassRead | undefined): LngLat | undefined {
    const near = (this.tiles ?? []).filter(({ tile }) => {
      const { x, y } = lngLatToTile(tile, ...plaza.at);
      const reach = (PLAZA.apart + PLAZA.off[1] + PLAZA.room) / metersPerUnit(tile);
      return x > -reach && y > -reach && x < EXTENT + reach && y < EXTENT + reach;
    });
    // Until the tile next to it was there, nobody knew what lies beyond the edge.
    if (!plaza.rounds || near.length > plaza.tiles) {
      plaza.rounds = roundsOf(plaza, near);
      plaza.tiles = near.length;
      plaza.ruled = 0;
    }
    const { rounds } = plaza;
    while (plaza.ruled < rounds.length && !suits(rounds[plaza.ruled]!, read)) plaza.ruled++;
    return rounds[plaza.ruled];
  }
}
