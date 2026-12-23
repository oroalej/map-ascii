/**
 * Where the city digs up a street on a day (SPEC.md §4 "Street works"). Each of the finest tiles
 * decides alone, from the day and its own place, so every visitor finds the same crews whatever
 * loaded first and from wherever they came.
 */
import {
  lngLatToTile,
  TILE_EXTENT,
  tileToLngLat,
  type EmergencyTarget,
  type ProcessionRoute,
} from '@atlas/shared';
import { laneLayout, PARKED } from './config';
import { trafficRings } from './ground-events';
import { LifeLine, SITE_STRIDE } from './geometry';
import { narrowFits, type Narrow } from './narrows';
import {
  bodyCorners,
  bodyHitsPolygon,
  boundsOf,
  segmentCrossing,
  type Body,
  type Point,
  type Polygon,
} from './occupancy';
import { between, hashString, random, sample } from './random';
import type { TileLife } from './simulate';

export const REPAIR_SITES = {
  /** The tile zoom that decides: the archive's finest. In coarser ones nobody digs. */
  tileZoom: 16,
  /** The narrowest that lets a truck by, and from where on cars park along it, m. */
  width: [6, PARKED.minWidth],
  /** How far it may stray from a straight line beside the crew, m. */
  strays: 0.3,
  /**
   * Between two places looked at along a street, m, and from what gap on what follows counts as
   * another stretch of it, as behind a junction.
   */
  every: 4,
  apart: 40,
  /**
   * How far they keep from where people wait for a ride, from a bridge, from the way out of a hospital
   * or a station, and from where an event goes, m.
   */
  clear: { stop: 40, bridge: 8, station: 45, event: 24 },
  /**
   * How far a wall may stand inside the curb, m, for so far either way from the middle: many houses
   * stand right at it, some with a corner in the street. And how far from the curb the nearest is on
   * the crew's side where a bus gets back into its lane, as its tail swings out there.
   */
  walls: { inside: 0.2, reach: 24, swing: { room: 0.5, from: 20, to: 32 } },
  /** How long the dig itself is, m, and how much more they fence off, for their heaps and tools. */
  dig: [5.5, 7],
  around: 12,
  /** From where to where across the street they fence it off: from so far past its center line that a
   * bus gets by between them and the houses, to past its curb by so much that no motorcycle squeezes
   * through there, m. */
  inner: 0.6,
  beyond: 0.7,
} as const;

export type RepairSite = {
  /** Its day, its tile and its place there. */
  id: string;
  seed: number;
  /** The middle of what is fenced off, on the center line, in the tile's units. */
  x: number;
  y: number;
  /** Along the street, so that the lane on its right is the one dug up: x east and y south. */
  hx: number;
  hy: number;
  /** The street's width, and how long the dig and all that is fenced off are, m. */
  width: number;
  dig: number;
  length: number;
};

/** What else keeps a crew away, which can come after the tiles do. */
export type KeptClear = {
  /** The city's events, whose streets stay whole on every day: visitors can play them at any time. */
  routes: readonly ProcessionRoute[];
  /** Where its emergency crews drive to. */
  targets?: ReadonlyMap<string, EmergencyTarget> | undefined;
};

const SALT = 0x5d1c72e9;
/** Raw hashes of neighboring days and tiles lie close together: never use one as it is. */
const seedOf = (value: string) => Math.floor(random(hashString(value) ^ SALT)() * 0x1_0000_0000);

/**
 * Whether a tile has a crew on a day. All tiles draw from one even spread (Roberts' R2 sequence)
 * that starts elsewhere every day, not each from its own hash: so there are about as many in any
 * view, where chance alone would crowd one and leave the next without.
 */
export function digsOn({ x, y }: { x: number; y: number }, day: number, share: number) {
  const drawn = seedOf(`repairs/${day}`) / 0x1_0000_0000 + x * 0.7548776662466927 + y * 0.5698402909980532; // prettier-ignore
  return drawn - Math.floor(drawn) < share;
}

export const narrowOf = (
  life: TileLife,
  site: Pick<RepairSite, 'id' | 'x' | 'y' | 'hx' | 'hy' | 'width' | 'length'>,
): Narrow => ({
  id: site.id,
  at: tileToLngLat(life.tile, site),
  heading: [site.hx, site.hy],
  length: site.length,
  across: [REPAIR_SITES.inner, site.width / 2 + REPAIR_SITES.beyond],
});

/** Along its line (1) or against it: with the lane to dig up on the right. */
type Side = 1 | -1;
/** m from a street's start, and the sides with room for a crew. */
type Place = { at: number; sides: Side[] };
/** A piece of street with room for a crew and a queue: between two junctions, say. */
type Stretch = { seed: number; line: number; places: Place[] };
type Line = { points: Point[]; along: number[] };

function lineOf({ geo, perMeter }: TileLife, line: number): Line {
  const points: Point[] = [],
    along: number[] = [];
  for (let v = geo.starts[line]!; v < geo.starts[line + 1]!; v++) {
    const p = { x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! },
      last = points.at(-1);
    points.push(p);
    along.push(last ? along.at(-1)! + Math.hypot(p.x - last.x, p.y - last.y) / perMeter : 0);
  }
  return { points, along };
}
function pointAt({ points, along }: Line, meters: number): Point {
  let i = 1;
  while (i < along.length - 1 && along[i]! < meters) i++;
  const [a, b] = [points[i - 1]!, points[i]!];
  const share = (meters - along[i - 1]!) / (along[i]! - along[i - 1]! || 1);
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}
/** The way of a street at a place, if it is straight enough there. */
function straightAt(road: Line, at: number, half: number, perMeter: number): Point | undefined {
  const [from, to] = [pointAt(road, at - half), pointAt(road, at + half)];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [hx, hy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  const strays = road.points.some(
    (p, i) =>
      Math.abs(road.along[i]! - at) <= half &&
      Math.abs((p.x - from.x) * hy - (p.y - from.y) * hx) > REPAIR_SITES.strays * perMeter,
  );
  return strays ? undefined : { x: hx, y: hy };
}

const SIDES: readonly Side[] = [1, -1];
const LONGEST = REPAIR_SITES.dig[1] + REPAIR_SITES.around;

type Wall = { rings: Polygon; box: ReturnType<typeof boundsOf> };
const wallOf = (rings: Polygon): Wall => ({ rings, box: boundsOf(rings[0]!) });
function meets(road: Body, walls: readonly Wall[]) {
  const corners = bodyCorners(road);
  const [west, north, east, south] = boundsOf(corners);
  return walls.some(
    ({ rings, box }) =>
      box[0] <= east &&
      box[2] >= west &&
      box[1] <= south &&
      box[3] >= north &&
      bodyHitsPolygon(road, rings, corners),
  );
}
/** The lines of a tile's rivers, and whatever stands or lies in the way of a crew. */
type Barriers = { rivers: number[]; walls: Wall[] };
const barriersIn = ({ geo }: TileLife): Barriers => ({
  rivers: [...geo.kinds.keys()].filter(
    (line) => geo.kinds[line] === LifeLine.river || geo.kinds[line] === LifeLine.canal,
  ),
  walls: (geo.areas ?? [])
    .filter(({ water, kind }) => water || kind === 'blocked' || kind === 'vehicle-blocked')
    .map(({ rings }) => wallOf(rings)),
});
/** Whether a crew would be on a bridge, by people who wait or before a hospital. */
function occupied({ geo, perMeter }: TileLife, road: Body, rivers: readonly number[]) {
  const { clear } = REPAIR_SITES;
  const near = (x: number, y: number, meters: number) =>
    Math.hypot(x - road.x, y - road.y) < meters * perMeter;
  for (let i = 0; i < geo.sites.length; i += SITE_STRIDE)
    if (near(geo.sites[i]!, geo.sites[i + 1]!, clear.stop)) return true;
  if (geo.hospitals?.some((h) => near(h.x, h.y, h.radius / perMeter + clear.station))) return true;
  const vertex = (v: number): Point => ({ x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! });
  const end = (by: number): Point => ({
    x: road.x + (road.hx * by * road.length) / 2,
    y: road.y + (road.hy * by * road.length) / 2,
  });
  const [from, to] = [end(-1), end(1)];
  for (const line of rivers)
    for (let v = geo.starts[line]! + 1; v < geo.starts[line + 1]!; v++)
      if (segmentCrossing(from, to, vertex(v - 1), vertex(v))) return true;
  return false;
}
/** Whether no wall is in the way of a bus that swings round a crew on the right side of a street. */
function clearOfWalls({ x, y, hx, hy, width }: Omit<Body, 'length'>, pm: number, walls: Wall[]) {
  const { inside, reach, swing } = REPAIR_SITES.walls;
  const street = { x, y, hx, hy, length: 2 * reach * pm, width: width - 2 * inside * pm };
  if (meets(street, walls)) return false;
  const half = width / 2 + swing.room * pm,
    middle = ((swing.from + swing.to) / 2) * pm;
  return [-middle, middle].every((ahead) => {
    const at = { x: x + hx * ahead - (hy * half) / 2, y: y + hy * ahead + (hx * half) / 2 };
    return !meets({ ...at, hx, hy, length: (swing.to - swing.from) * pm, width: half }, walls);
  });
}

type Found = { kept: KeptClear; stretches: readonly Stretch[] };
const found = new WeakMap<TileLife['geo'], Found>();
/** Every stretch of public two-way street in a tile with room for a crew, in a shuffled order. */
function stretchesIn(life: TileLife, { routes, targets }: KeptClear): readonly Stretch[] {
  const { tile, geo, perMeter } = life;
  const saved = found.get(geo);
  if (saved?.kept.routes === routes && saved.kept.targets === targets) return saved.stretches;
  const { width, every, apart, clear } = REPAIR_SITES;
  const streets = new Set(geo.peddlerStreetIds);
  const lines = [...geo.kinds.keys()].filter((line) => {
    const wide = geo.widths[line]!;
    return (
      geo.kinds[line]! <= LifeLine.roadMinor &&
      streets.has(geo.lineIds?.[line] ?? -1) &&
      !geo.oneway?.[line] &&
      !geo.navigationOnly?.[line] &&
      wide >= width[0] &&
      wide < width[1] &&
      laneLayout(wide).count === 1
    );
  });
  const out: Stretch[] = [];
  if (lines.length) {
    const { rivers, walls } = barriersIn(life);
    const inTile = (at: readonly [number, number]) => lngLatToTile(tile, ...at);
    const events = routes
      .flatMap(trafficRings)
      .map((ring) => wallOf([ring.map(inTile)]))
      .filter(({ box: [x0, y0, x1, y1] }) => Math.max(x0, y0) < TILE_EXTENT && Math.min(x1, y1) > 0); // prettier-ignore
    const stations = [...(targets?.values() ?? [])]
      .filter(({ kind }) => kind !== 'building')
      .map(({ at }) => inTile(at));
    for (const line of lines) {
      const road = lineOf(life, line),
        wide = geo.widths[line]!;
      let stretch: Stretch | undefined;
      for (let at = LONGEST; at <= road.along.at(-1)! - LONGEST; at += every) {
        const p = pointAt(road, at),
          way = straightAt(road, at, LONGEST / 2, perMeter);
        if (!way) continue;
        const body = (beyond: number): Body => ({
          ...{ ...p, hx: way.x, hy: way.y },
          ...{ length: (LONGEST + 2 * beyond) * perMeter, width: wide * perMeter },
        });
        if (
          stations.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < clear.station * perMeter) ||
          occupied(life, body(clear.bridge), rivers) ||
          meets(body(clear.event), events)
        )
          continue;
        const sides = SIDES.filter((side) => {
          const [hx, hy] = [way.x * side, way.y * side];
          const site = { id: '', ...p, hx, hy, width: wide, length: LONGEST };
          return (
            clearOfWalls({ ...body(0), hx, hy }, perMeter, walls) &&
            narrowFits(life, narrowOf(life, site))
          );
        });
        if (!sides.length) continue;
        if (!stretch || at - stretch.places.at(-1)!.at > apart) {
          const id = `${geo.lineIds![line]}/${Math.round(p.x)}/${Math.round(p.y)}`;
          out.push((stretch = { seed: seedOf(id), line, places: [] }));
        }
        stretch.places.push({ at, sides });
      }
    }
  }
  out.sort((a, b) => a.seed - b.seed || a.line - b.line);
  found.set(geo, { kept: { routes, targets }, stretches: out });
  return out;
}

/**
 * Where a tile's crew digs on a day, if it has one and there is room anywhere. If it turns out that
 * something can't get past them there, another `attempt` finds another place in the same street.
 */
export function repairSite(
  life: TileLife,
  day: number,
  share: number,
  kept: KeptClear,
  attempt = 0,
): RepairSite | undefined {
  const { tile, geo, perMeter } = life;
  if (tile.z !== REPAIR_SITES.tileZoom || !digsOn(tile, day, share)) return;
  const all = stretchesIn(life, kept),
    count = all.length;
  const seed = seedOf(`${day}/${tile.x}/${tile.y}`);
  // They work their way through the tile, a street a day, and rest a day where there is only one:
  // nobody digs up again tomorrow what they closed today.
  const turn = day + (seedOf(`${tile.x}/${tile.y}`) & 1023);
  if (!count || (count === 1 && turn % 2)) return;
  const { line, places } = all[turn % count]!,
    road = lineOf(life, line),
    own = (tag: number) => sample(seed, attempt, tag);
  const { at, sides } = places[Math.floor(own(1) * places.length)]!,
    { x, y } = pointAt(road, at),
    way = straightAt(road, at, LONGEST / 2, perMeter)!,
    side = sides[Math.floor(own(2) * sides.length)]!;
  const dig = between(own.bind(undefined, 3), REPAIR_SITES.dig);
  return {
    id: `repair/${day}/${tile.x}/${tile.y}/${Math.round(x)}/${Math.round(y)}`,
    ...{ seed, x, y, hx: way.x * side, hy: way.y * side, dig },
    ...{ width: geo.widths[line]!, length: dig + REPAIR_SITES.around },
  };
}
