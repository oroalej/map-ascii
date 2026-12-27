/**
 * A stretch of street with something in the way over part of its width (SPEC.md §4 "Street works"):
 * a dug-up lane, or whatever else a caller puts there. Vehicles bend round it, and where that takes
 * them into the oncoming lane the two ways take turns. Whoever puts one there also draws it.
 *
 * One appears, moves or goes only while no vehicle is near enough to be shifted by it, or while
 * nobody sees it, so none ever jumps sideways: until then both ways wait before it (`placed`).
 *
 * Whose turn it is depends on where everyone is now, counted again each step: whoever is lifted out,
 * turned round, handed to another tile or born meanwhile can't upset it.
 */
import { TILE_EXTENT as EXTENT, VEHICLE_TYPES } from '@atlas/shared';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { FOLLOW, kinematicsOf, laneOffset, ROAD_AVOID } from './config';
import type { LifeDiagnostics } from './diagnostics';
import { emergencyParked, isUrgent } from './emergency';
import { inTile, LifeLine } from './geometry';
import type { Arm } from './junctions';
import {
  bendAt,
  bendClears,
  bendSlope,
  laneBend,
  LANE_BEND,
  type LaneSpec,
  type LaneTerrain,
} from './lane-clearance';
import { approach, type MotionLimit } from './motion';
import { bodyHitsPolygon, type Body, type Point, type Polygon } from './occupancy';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

export type Narrow = {
  /** Stable for as long as it is the same one, and unlike any other owner's. */
  id: string;
  /** Its middle, on the center line of the street, [lng, lat]. */
  at: readonly [number, number];
  /** Along the street, either way: a unit vector, x east and y south. `across` counts from it. */
  heading: readonly [number, number];
  /** How much of the street's length nobody can use, m. */
  length: number;
  /** From where to where across it, m to the right of the center line as seen along `heading`. */
  across: readonly [from: number, to: number];
  /**
   * How the two ways take turns, s: at least so long for one, and no longer than so long while
   * someone waits on the other side. By default as short as the traffic allows.
   */
  turns?: { least: number; most: number };
  /** Somebody wants it just there, so it makes do with less room around it (`NARROWS.tight`). */
  tight?: true;
  /** It isn't there yet: how everyone gets past it is worked out, but nobody minds it so far. */
  waits?: true;
  /** All the same, whoever comes along `heading` stops before it, if they can, but for these. */
  lets?: ReadonlySet<Mover>;
  /**
   * For now nobody sets off into it who comes along `heading`, or who comes against it, as somebody
   * else moves about in there: so far before their stop, m, the first of them has to wait instead.
   */
  held?: readonly [along: number | undefined, against: number | undefined];
  /**
   * Somebody has a look at whoever's turn it is: each stands at the stop for so long, s, from least to
   * most, before going in. With more than so many in line they are waved through, and so are
   * those before somebody with the lights on.
   */
  checks?: { seconds: readonly [least: number, most: number]; queue: number };
};

/** How one is doing, for whoever draws it and the flaggers beside it. */
export type NarrowState = {
  /** Whether it is in the way by now; before that there is nothing to draw. */
  placed: boolean;
  /** Whether it can be: it never is where `narrowFits` says no, or where a vehicle can't get past. */
  fits: boolean;
  /** Whether it is there, or comes as soon as nobody is in its way: not while another one is too near. */
  may: boolean;
  /** Whether the two ways take turns at all: not where nobody has to cross the center line. */
  shared: boolean;
  /** Whose turn it is: along `heading` (1), against it (-1), or neither while the last ones clear it. */
  turn: 1 | -1 | 0;
  /** How many wait on either side: those along `heading`, then those against it. */
  waiting: readonly [number, number];
  /** The same for those who are between its two stops right now. */
  inside: readonly [number, number];
  /**
   * Where the first of them stops, m from the middle along the street, both positive: before it for
   * those along `heading`, and after it for those against it.
   */
  stops: readonly [number, number];
  /** Who is being looked at there right now (`Narrow.checks`), on either side. */
  checking: readonly [Mover | undefined, Mover | undefined];
};

type Way = 1 | -1;

export const NARROWS = {
  /** How fast they go past it, m/s. */
  pace: 4,
  turns: { least: 8, most: 25 },
  /** A street is the one meant if its center line runs this near, m, and so much the same way (cosine). */
  match: { metres: 2, heading: 0.966 },
  /**
   * So far before a stop, m, a vehicle looks out for whose turn it is, and is reckoned with. So near
   * a stop, before or after, no vehicle stays that is in the way without showing.
   */
  look: 60,
  /** A turn ends early once nobody of that way is this near the stop, m, and someone waits opposite. */
  gap: 30,
  /** Slower than this someone stands, m/s. */
  standing: 1,
  /** Between whoever waits and whoever comes out past them, m. */
  clear: 1,
  /** So near its stop one stands there to be looked at, m. */
  checked: 1.5,
  /** How far past its stop a vehicle still counts as waiting there, m. */
  past: 0.25,
  /** Whoever would have to brake this much harder than usual to stop goes on, with so much slack, m. */
  hardBrake: 1.6,
  hardMargin: 1,
  /** Nobody drives in unless there is this much room behind the last one standing beyond it, m. */
  keepClear: { look: 15, room: 3 },
  /** Nobody overtakes or slips past a queue from so far before a stop, m. */
  calm: 45,
  /** What it takes to pull over to the curb, m: so far from a stop, or past it all, is one free. */
  curb: 14,
  /** In a queue this long, m, nobody turns round before it got nowhere for so long, s. */
  jam: { queue: 150, seconds: 120 },
  /** Room to the edge of the road that nobody fits through, m: it is taken along, and this much more. */
  edge: { gap: 1.1, more: 1.5 },
  /** Both ways are held so long for it to empty, s, then let through again for as long as `rest`. */
  patience: { hold: 45, rest: 20 },
  /** A tile this new in view, s, has shown nobody who could be missed yet. */
  unseen: 0.25,
  /** How many kinds of vehicles are led past in a step while a month goes by, not one. */
  hurry: 6,
  /** And where somebody clicked for it, and waits to hear whether there is room. */
  asked: 4,
  /**
   * Where one fits (`narrowFits`), m: how far its stops keep from a junction, lights, rails or the
   * end of the line, from a dead end, where vehicles turn round, and from the edge of the tile. The
   * street is as good as straight between them (cosine), and so far beyond them it has no corner
   * where long ones waiting in line would leave nobody past.
   */
  site: { room: 12, deadEnd: 30, tile: 25, bend: 0.985, queue: 35, corner: 0.9 },
  /**
   * The same where one is wanted just there (`Narrow.tight`): whoever waits stands right at the corner,
   * and crossings and stops only have to keep so far, m, from what nobody can use.
   */
  tight: { room: 3, deadEnd: 12, tile: 3, bend: 0.97, queue: 0, corner: 0.9, beside: 4 },
  /** Beside the shift over its slope, how much longer the way round is than that, m. */
  ramp: 7,
  /** So much of the street, m, is left for a queue between the stops of two of them. */
  apart: 60,
} as const;

/** The kinds that drive on streets, one of each size. */
const CRAFTS: readonly CraftType[] = (
  [...VEHICLE_TYPES, 'ambulance', 'police', 'firetruck', 'garbagetruck'] as readonly CraftType[]
).filter(
  (kind, i, all) =>
    all.findIndex(
      (other) =>
        VEHICLES[other].length === VEHICLES[kind].length &&
        VEHICLES[other].width === VEHICLES[kind].width &&
        VEHICLES[other].curb === VEHICLES[kind].curb,
    ) === i,
);

/** What is settled about one by the street it stands in. */
type Shape = {
  /** Whether every kind of vehicle gets past it. */
  fits: boolean;
  shared: boolean;
  /** Where each way's first one stops, m from the middle, for `heading` and against it. */
  stops: [number, number];
  /** Past there a tail is back in its lane, m from the middle, for `heading` and against it. */
  ends: [number, number];
};

/** One of them in the street of one loaded tile. */
type Site = {
  run: Run;
  life: TileLife;
  line: number;
  /** Its middle: tile units along the line, and tile metres. */
  along: number;
  x: number;
  y: number;
  /** Which way the line runs, seen along `heading`. */
  sign: Way;
  polygon: Polygon;
  obstacle: LaneTerrain;
  suits: boolean;
};

type Check = { m: Mover; until: number };

/** One of them, whichever tiles are loaded. */
type Run = {
  narrow: Narrow;
  owner: string;
  /** It isn't wanted any more, or not there. */
  leaving: boolean;
  placed: boolean;
  /** Nothing but whoever drives there is in its way. */
  may?: boolean;
  /** Since when both ways are held for it to empty; until when not, after that took too long. */
  holding?: number;
  rest: number;
  turn: Way | 0;
  /** Whose turn it was, and who goes next, while it empties. */
  last: Way | 0;
  next: Way | 0;
  since: number;
  /** Since when someone of either way wants to go. */
  asked: [number | undefined, number | undefined];
  waiting: [number, number];
  inside: [number, number];
  /** Who stands there to be looked at, and until when; and who has been. */
  checking: [Check | undefined, Check | undefined];
  checked: WeakSet<Mover>;
  sites: Map<TileLife, Site | null>;
  live?: Site;
  /** The same in whichever tile it is, and what is still being worked out of it. */
  shape?: Shape;
  shaping?: Generator<void, Shape | undefined, void>;
};

/** One of a site's vehicles, by where it is on its own way: m past the middle, or to its stop. */
type Passer = { m: Mover; t: number; half: number; v: number; ahead: number };
type Traffic = Record<'coming' | 'inside' | 'past', [Passer[], Passer[]]>;

/** What narrows need of the world they are in. */
export type NarrowWorld = {
  clock: number;
  tiles: readonly TileLife[];
  owns(life: TileLife, p: { x: number; y: number }): boolean;
  /** Whether vehicles show at all now, and whether this one is among those out and about. */
  shown: boolean;
  out(life: TileLife, m: Mover): boolean;
  /** Whether whoever is where it is moves now: far out of view everyone stands still. */
  moves(life: TileLife, m: Mover): boolean;
  /** Whether a body, in tile metres, is out of everyone's sight. */
  unseen(life: TileLife, body: Body): boolean;
  /** Whether months go by at once: then it is as if nobody saw what comes and goes, or who. */
  leaps?: boolean;
  /** Whether the rescue boat is so near to a place, m in the tile: nothing gets in its way there. */
  afloat?(life: TileLife, at: Point, reach: number): boolean;
  /** Take a vehicle that nobody sees off the street, unless something keeps it there. */
  drop(life: TileLife, m: Mover): void;
};

const side = (way: Way) => (way === 1 ? 0 : 1);
const lengthOf = (m: Mover) => (m.vehicle ? VEHICLES[m.vehicle].length : 4);
const seedOf = (m: Mover) => m.routing?.seed ?? 0;
const exitOf = (m: Mover) => m.routing?.plan?.exit ?? m.next;
/** Whether one with its lights on is on its way, and whether one stands by the street for a while. */
const hurries = (m: Mover) => isUrgent(m) && !emergencyParked(m);
const standsBy = (life: TileLife, m: Mover) => emergencyParked(m) || life.scenes.held(m);

const same = (a: Narrow, b: Narrow) =>
  a.length === b.length &&
  a.tight === b.tight &&
  a.at[0] === b.at[0] &&
  a.at[1] === b.at[1] &&
  a.heading[0] === b.heading[0] &&
  a.heading[1] === b.heading[1] &&
  a.across[0] === b.across[0] &&
  a.across[1] === b.across[1];

/** How wide half a road is for driving, m, and which offset each craft's lanes have. */
const halfRoad = (life: TileLife, line: number) => {
  const { span } = life.directionalLanes(line);
  return life.geo.oneway?.[line] ? span / 2 : span;
};

/** Every way a vehicle comes by along a line: its kind, its direction and the lane it prefers. */
function* passers(life: TileLife, line: number) {
  const oneway = life.geo.oneway?.[line] ?? 0,
    lanes = life.directionalLanes(line).count;
  for (const dir of [1, -1] as const) {
    if (oneway && oneway !== dir) continue;
    for (const vehicle of CRAFTS)
      for (let k = 0; k < (VEHICLES[vehicle].curb ? 1 : lanes); k++)
        yield { vehicle, dir, preference: (k + 0.5) / lanes };
  }
}

/** The street a narrow is meant for in a loaded tile, and where on it. */
export function findRoad(life: TileLife, { at, heading }: Pick<Narrow, 'at' | 'heading'>) {
  const p = lngLatToTile(life.tile, at[0], at[1]);
  if (!inTile(p)) return;
  const { geo, perMeter } = life;
  const c = geo.coords;
  let nearest = NARROWS.match.metres * perMeter,
    found: { line: number; along: number; x: number; y: number; sign: Way } | undefined;
  for (let line = 0; line < geo.kinds.length; line++) {
    if (geo.kinds[line]! > LifeLine.roadMinor || geo.navigationOnly?.[line]) continue;
    let start = 0;
    for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++) {
      const ax = c[v * 2]!,
        ay = c[v * 2 + 1]!,
        dx = c[v * 2 + 2]! - ax,
        dy = c[v * 2 + 3]! - ay,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const d = Math.max(0, Math.min(length, ((p.x - ax) * dx + (p.y - ay) * dy) / length)),
        x = ax + (dx / length) * d,
        y = ay + (dy / length) * d,
        gap = Math.hypot(p.x - x, p.y - y),
        along = (dx * heading[0] + dy * heading[1]) / length;
      if (gap <= nearest && Math.abs(along) >= NARROWS.match.heading) {
        nearest = gap;
        found = { line, along: start + d, x, y, sign: along > 0 ? 1 : -1 };
      }
      start += length;
    }
  }
  return found;
}

/** `across`, out past the edge of the road where nobody fits through beside it. */
function widened(life: TileLife, line: number, [from, to]: Narrow['across']): [number, number] {
  const edge = halfRoad(life, line) + ROAD_AVOID.shoulder,
    { gap, more } = NARROWS.edge;
  return [
    from < -edge + gap ? Math.min(from, -edge - more) : from,
    to > edge - gap ? Math.max(to, edge + more) : to,
  ];
}

/** How far a narrow's stops may be from its middle, m: a little more than `shapeOf` finds. */
function reachOf(
  life: TileLife,
  line: number,
  sign: Way,
  narrow: Pick<Narrow, 'length' | 'across'>,
) {
  const [from, to] = widened(life, line, narrow.across),
    half = halfRoad(life, line),
    oneway = life.geo.oneway?.[line] ?? 0;
  let most = 0;
  for (const { vehicle, dir, preference } of passers(life, line)) {
    const { width, curb } = VEHICLES[vehicle],
      base = laneOffset(2 * half, width, preference, curb, oneway),
      // Across it as this one sees it.
      [a, b] = dir * sign === 1 ? [from, to] : [-to, -from],
      [left, right] = [base - width / 2, base + width / 2];
    if (right <= a || left >= b) continue;
    const edge = half + ROAD_AVOID.shoulder;
    const shifts = [
      ...(a + edge >= width ? [right - a] : []),
      ...(edge - b >= width ? [b - left] : []),
    ];
    if (!shifts.length) return;
    most = Math.max(most, Math.min(...shifts));
  }
  return narrow.length / 2 + (most ? most / LANE_BEND.slope + NARROWS.ramp : NARROWS.ramp);
}

/**
 * Whether one may stand there, as far as a street of a loaded tile tells: it is one straight piece
 * of a single road from a queue's length before it to a queue's length after it, all in one tile of
 * the deepest zoom, with no junction, lights, rails, crossing, stop or parked vehicle in between, and
 * wide enough for a bus to get past. Nobody on foot is ever in the way of that: they only step onto
 * a road at a crossing. It costs little, so a caller can try many places.
 */
export function narrowFits(
  life: TileLife,
  narrow: Pick<Narrow, 'at' | 'heading' | 'length' | 'across' | 'tight'>,
): boolean {
  const road = findRoad(life, narrow);
  if (!road || !suits(life, road, narrow)) return false;
  const polygon = ringOf(life, road, narrow);
  return !parkedIn(life, polygon) && roomBeside(life, road, narrow, obstacleOf(polygon));
}

/** So near, m, two outlines touch. */
const TOUCH = 0.02;

/** Whether the longest gets past beside it, for all that always stands by the road. */
function roomBeside(
  life: TileLife,
  { line, along, sign }: NonNullable<ReturnType<typeof findRoad>>,
  narrow: Pick<Narrow, 'length' | 'across'>,
  obstacle: LaneTerrain,
): boolean {
  const [from, to] = widened(life, line, narrow.across);
  return ([1, -1] as const).every((dir) => {
    if (life.geo.oneway?.[line] && life.geo.oneway[line] !== dir) return true;
    const { lane, bend, terrain } = life.laneOn('bus', line, dir, 0.5);
    if (!terrain) return true;
    const total = life.lineLength(line) / life.perMeter,
      middle = dir === 1 ? along / life.perMeter : total - along / life.perMeter,
      half = (narrow.length + lane.length) / 2,
      under = bend ?? new Float32Array(Math.floor(total / LANE_BEND.sampleM) + 1),
      center = lane.base + bendAt(under, middle),
      [a, b] = dir * sign === 1 ? [from, to] : [-to, -from];
    return [0, a - center - lane.width / 2 - TOUCH, b - center + lane.width / 2 + TOUCH].some(
      (shift) =>
        center + shift >= lane.lo &&
        center + shift <= lane.hi &&
        bendClears(
          lane,
          under.map((v) => v + shift),
          both(obstacle, terrain),
          middle - half,
          middle + half,
        ),
    );
  });
}

/** Whether the widest two can pass each other on a road, as whoever waits and whoever comes out do. */
function meet(life: TileLife, line: number) {
  if (life.geo.oneway?.[line]) return true;
  const widest = Math.max(...CRAFTS.map((kind) => VEHICLES[kind].width));
  // Where there are several lanes, the wide ones keep to the right one.
  return 2 * laneOffset(2 * halfRoad(life, line), widest, 1) - widest >= FOLLOW.roadGap;
}

function suits(
  life: TileLife,
  { line, along, sign }: NonNullable<ReturnType<typeof findRoad>>,
  narrow: Pick<Narrow, 'heading' | 'length' | 'across' | 'tight'>,
): boolean {
  const { geo, perMeter: pm } = life,
    { tight } = narrow,
    site = NARROWS[tight ? 'tight' : 'site'],
    reach = reachOf(life, line, sign, narrow);
  if (reach === undefined || !meet(life, line)) return false;
  const length = life.lineLength(line);
  for (const [room, atStart] of [
    [along, true],
    [length - along, false],
  ] as const)
    if (room < (reach + (life.continuesRoad(line, atStart) ? site.room : site.deadEnd)) * pm)
      return false;
  const clear = (reach + site.room) * pm;
  if (
    life.junctionIndex.near(line, along, clear) ||
    life.signals.near(line, along, clear) ||
    life.railCrossings.near(line, along, clear)
  )
    return false;
  let start = 0,
    middle = { x: 0, y: 0 };
  const ends: { x: number; y: number }[] = [];
  const c = geo.coords;
  for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++) {
    const ax = c[v * 2]!,
      ay = c[v * 2 + 1]!,
      dx = c[v * 2 + 2]! - ax,
      dy = c[v * 2 + 3]! - ay,
      l = Math.hypot(dx, dy);
    if (!l) continue;
    const at = (s: number) => ({ x: ax + (dx / l) * (s - start), y: ay + (dy / l) * (s - start) });
    const on = (s: number) => s >= start && s < start + l;
    const straight = Math.abs(dx * narrow.heading[0] + dy * narrow.heading[1]) / l;
    for (const [room, least] of [
      [reach, site.bend],
      [reach + site.queue, site.corner],
    ] as const)
      if (straight < least && start < along + room * pm && start + l > along - room * pm)
        return false;
    if (on(along)) middle = at(along);
    for (const s of [along - (reach + site.tile) * pm, along + (reach + site.tile) * pm])
      if (on(Math.max(0, Math.min(length - 1e-6, s)))) ends.push(at(s));
    start += l;
  }
  // The deepest tiles nest in all others, so it is in one tile at every zoom.
  const scale = 2 ** (DEEPEST_TILE - life.tile.z) / EXTENT;
  const tile = (p: { x: number; y: number }) =>
    `${Math.floor(p.x * scale)}/${Math.floor(p.y * scale)}`;
  if (ends.some((p) => tile(p) !== tile(middle))) return false;
  // Who crosses the street, or stops there, does so where nothing stands.
  const beside = tight ? narrow.length / 2 + NARROWS.tight.beside : reach;
  return (
    !life.pedestrianCrossings.near(line, { x: middle.x / pm, y: middle.y / pm }, beside) &&
    !life.scenes.sites.some(
      (s) =>
        s.modes &&
        // Not where someone hails a ride just now: they will be gone, and it can stop short of it.
        s.kind !== 'curb' &&
        s.road === line &&
        Math.abs((s.x - middle.x) * narrow.heading[0] + (s.y - middle.y) * narrow.heading[1]) <
          (beside + 8) * pm,
    )
  );
}

/** The deepest zoom of the tiles that anyone lives in. */
const DEEPEST_TILE = 16;

/** Its outline in tile metres. */
function ringOf(
  life: TileLife,
  { line, x, y }: { line: number; x: number; y: number },
  { heading: [hx, hy], length, across }: Pick<Narrow, 'heading' | 'length' | 'across'>,
): Polygon {
  const [from, to] = widened(life, line, across),
    pm = life.perMeter;
  const corner = (ahead: number, right: number) => ({
    x: x / pm + hx * ahead - hy * right,
    y: y / pm + hy * ahead + hx * right,
  });
  const [back, front] = [-length / 2, length / 2];
  return [
    [
      corner(back, from),
      corner(front, from),
      corner(front, to),
      corner(back, to),
      corner(back, from),
    ],
  ];
}

const parkedIn = (life: TileLife, polygon: Polygon) =>
  life.parked.some((p) => bodyHitsPolygon(parkedBody(life, p), polygon));
const parkedBody = (life: TileLife, p: TileLife['parked'][number]): Body => ({
  x: p.x / life.perMeter,
  y: p.y / life.perMeter,
  hx: p.hx,
  hy: p.hy,
  length: VEHICLES[p.vehicle].length,
  width: VEHICLES[p.vehicle].width,
});

const obstacleOf = (polygon: Polygon): LaneTerrain => {
  const xs = polygon[0]!.map((p) => p.x),
    ys = polygon[0]!.map((p) => p.y);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return {
    near: (ax, ay, bx, by) => ax <= x1 && bx >= x0 && ay <= y1 && by >= y0,
    hits: (body) => bodyHitsPolygon(body, polygon),
  };
};

/** What a lane does to get round a narrow, on top of what it did before. */
function roundBend(
  lane: LaneSpec,
  under: Float32Array | undefined,
  { obstacle }: Site,
  terrain: LaneTerrain,
) {
  return laneBend({ ...lane, round: { under } }, both(obstacle, terrain));
}
/** What stands in the way for a while, and all that always does: only near the first of them. */
const both = (obstacle: LaneTerrain, terrain: LaneTerrain): LaneTerrain => ({
  near: (x0, y0, x1, y1) => obstacle.near(x0, y0, x1, y1),
  hits: (body) => obstacle.hits(body) || terrain.hits(body),
});
const sum = (under: Float32Array | undefined, more: Float32Array) =>
  under ? more.map((shift, i) => shift + under[i]!) : more;

/**
 * Where each way has to stop, from how every kind of vehicle really gets past: short enough of it
 * that nobody waiting there is bent at all, or in the way of whoever comes out. It pauses after each
 * kind, as each has a whole street to be bent along.
 */
function* shapeOf(site: Site): Generator<void, Shape | undefined, void> {
  const { life, line, along, sign } = site,
    { perMeter: pm } = life;
  const end = site.run.narrow.length / 2 + NARROWS.clear;
  const stops: [number, number] = [end, end],
    ends: [number, number] = [end, end];
  let shared = false,
    fits = true;
  for (const { vehicle, dir, preference } of passers(life, line)) {
    const { lane, bend: under, terrain } = life.laneOn(vehicle, line, dir, preference);
    if (!terrain) return;
    yield;
    const middle = (dir === 1 ? along : life.lineLength(line) - along) / pm,
      more = roundBend(lane, under, site, terrain),
      bend = more ? sum(under, more) : under,
      half = lane.length / 2,
      way = side((sign * dir) as Way);
    let from = -1,
      to = -1;
    more?.forEach((shift, i) => {
      if (Math.abs(shift) <= 1e-6) return;
      if (from < 0) from = i;
      to = i;
    });
    const around = [middle - end - half, middle + end + half] as const;
    fits &&=
      bendClears(
        lane,
        bend,
        both(site.obstacle, terrain),
        from < 0 ? around[0] : Math.min(around[0], from),
        from < 0 ? around[1] : Math.max(around[1], to),
      ) &&
      // All of the way round is on this one line.
      (!more || (from !== 0 && to !== more.length - 1));
    if (from < 0) continue;
    // Its nose where the bend is still a sample off: the way it heads looks one sample on.
    stops[way] = Math.max(stops[way], middle - (from - 2) - half);
    ends[way] = Math.max(ends[way], to + 2 - middle - half);
    if (life.geo.oneway?.[line]) continue;
    // Beyond its own lane and over the middle it is in the way of whoever comes against it.
    const limit = Math.min(0, lane.base - lane.width / 2) - 0.05;
    for (let i = from; i <= to; i++) {
      const s = i * LANE_BEND.sampleM,
        slope = bendSlope(bend!, s),
        norm = Math.hypot(1, slope),
        center = lane.base + bendAt(bend!, s) - lane.width / 2 / norm,
        swing = (half * slope) / norm;
      if (Math.min(center + swing, center - swing) >= limit) continue;
      shared = true;
      const front = center + swing < limit ? half : -half;
      stops[1 - way] = Math.max(stops[1 - way]!, s + front - middle + NARROWS.clear);
    }
  }
  return { fits, shared, stops, ends };
}

/** What a vehicle has to heed: its stop, if it isn't its turn, and where it slows down, tile units. */
type Limit = { stop?: number; pace?: number };

/** What stands in the streets of one tile, for the vehicles there; a tile without any has none. */
export class TileNarrows {
  readonly limits = new Map<Mover, Limit>();
  private readonly byLine = new Map<number, Site[]>();
  private readonly bends = new Map<string, Float32Array | undefined>();

  constructor(private readonly life: TileLife) {}

  get empty() {
    return !this.byLine.size;
  }
  add(site: Site) {
    const on = this.byLine.get(site.line);
    if (on) on.push(site);
    else this.byLine.set(site.line, [site]);
    this.rebend();
  }
  remove(site: Site) {
    const on = this.byLine.get(site.line)!.filter((other) => other !== site);
    if (on.length) this.byLine.set(site.line, on);
    else this.byLine.delete(site.line);
    this.rebend();
  }
  /** Something came or went, so lanes run differently. */
  rebend() {
    this.bends.clear();
    this.life.memos.changed();
  }
  /** The same, but for what is there for good: whoever isn't placed yet looks again. */
  reground() {
    this.rebend();
    for (const sites of this.byLine.values())
      for (const { run } of sites) if (!run.placed) run.shape = run.shaping = undefined;
  }

  /** How a lane runs that bends like that without them. */
  bend(
    vehicle: CraftType,
    line: number,
    dir: Way,
    preference: number,
    under: Float32Array | undefined,
  ): Float32Array | undefined {
    const sites = this.byLine.get(line);
    if (!sites?.some((site) => site.run.placed)) return under;
    const lanes = VEHICLES[vehicle].curb ? 1 : this.life.directionalLanes(line).count;
    const key = `${line}/${dir}/${vehicle}/${Math.min(lanes - 1, Math.floor(preference * lanes))}`;
    if (this.bends.has(key)) return this.bends.get(key);
    const { lane, terrain } = this.life.laneOn(vehicle, line, dir, preference);
    let bend = under;
    for (const site of sites) {
      const more = site.run.placed && terrain && roundBend(lane, bend, site, terrain);
      if (more) bend = sum(bend, more);
    }
    this.bends.set(key, bend);
    return bend;
  }

  /** Those along a line that matter to the traffic there, and how far before each a place is, m. */
  private *along(line: number, along: number, dir: Way) {
    for (const site of this.byLine.get(line) ?? []) {
      const { run } = site,
        { shape } = run;
      if (!shape || !(run.placed || run.holding !== undefined)) continue;
      const way = side((site.sign * dir) as Way);
      yield {
        site,
        way,
        ahead: -shape.stops[way] - (dir * (along - site.along)) / this.life.perMeter,
        /** Between its two stops, m. */
        across: shape.stops[0] + shape.stops[1],
      };
    }
  }
  /** The same for a vehicle: how far its nose is from each stop, and how much further its tail. */
  private *before(m: Mover) {
    const length = lengthOf(m);
    for (const at of this.along(m.line, this.life.alongLine(m), m.dir))
      yield { ...at, ahead: at.ahead - length / 2, over: at.across + length };
  }

  /** Whether a vehicle is between the stops, or partly. */
  inside(m: Mover): boolean {
    if (!this.byLine.has(m.line)) return false;
    for (const { ahead, over } of this.before(m))
      if (ahead < -NARROWS.past && ahead > -over) return true;
    return false;
  }
  /** Whether a vehicle that gets nowhere is in line for its turn, or in there: no reason to turn round. */
  keeps(m: Mover): boolean {
    if (!this.byLine.has(m.line) || (m.waiting ?? 0) >= NARROWS.jam.seconds) return false;
    for (const { ahead, over } of this.before(m))
      if (ahead > -over && ahead < NARROWS.jam.queue) return true;
    return false;
  }
  /** Whether a vehicle has one to pass so soon that it stays in line. */
  ahead(m: Mover): boolean {
    if (!this.byLine.has(m.line)) return false;
    for (const { ahead, over } of this.before(m))
      if (ahead > -over && ahead < NARROWS.look) return true;
    return false;
  }
  /**
   * Where a vehicle can stand that is to stop at the curb `remaining` m on: nobody gets there beside
   * one of them. So it is just short of it, or right after it if that is nearer or it's too late.
   * With `later` it can't come over to the curb yet. `there` says whether it is at the curb by now.
   */
  curbFor(m: Mover, remaining: number, there: boolean): { remaining: number; later: boolean } {
    let later = false;
    if (this.byLine.has(m.line))
      for (const { ahead, over } of this.before(m)) {
        const after = ahead + over + NARROWS.curb;
        // Once settled it stays so, but for the rounding.
        if (ahead <= -over || remaining <= ahead + 0.1) continue;
        const short = ahead >= 0 && (there || ahead >= NARROWS.curb);
        if (remaining < after && short && remaining - ahead <= after - remaining) {
          remaining = ahead;
          continue;
        }
        remaining = Math.max(remaining, after);
        later = true;
      }
    return { remaining, later };
  }
  /** Road left for whoever would change lanes or slip past a queue, m. */
  room(m: Mover): number {
    if (!this.byLine.has(m.line)) return Infinity;
    let room = Infinity;
    for (const { ahead, over } of this.before(m))
      if (ahead > -over) room = Math.min(room, Math.max(0, ahead - NARROWS.calm));
    return room;
  }
  /** Whether a point `along` a road, tile units, is between the stops or this near them. */
  near(line: number, along: number, reach: number): boolean {
    for (const { ahead, across } of this.along(line, along, 1))
      if (ahead < reach / this.life.perMeter && ahead > -across - reach / this.life.perMeter)
        return true;
    return false;
  }

  /**
   * Whether `m` must wait short of a junction, because the stop just beyond this exit is taken or
   * holds it where it would stand in the box.
   */
  entryBlocked(m: Mover, exit: Arm, radius: number): boolean {
    if (!this.byLine.has(exit.line)) return false;
    const { perMeter: pm } = this.life;
    for (const { site, way, ahead } of this.along(exit.line, exit.along, exit.out))
      if (ahead >= 0 && ahead < radius / pm + lengthOf(m) + FOLLOW.minGap && !open(site.run, way))
        return true;
    return false;
  }

  /** Slow down and wait, as `Narrows.step` has it. Returns whether it stands held at a stop. */
  vehicleLimit(m: Mover, dt: number, out: MotionLimit, diagnostics?: LifeDiagnostics): boolean {
    const limit = this.limits.get(m);
    if (!limit) return false;
    const { perMeter: pm } = this.life,
      brake = kinematicsOf(m.vehicle).brake * pm;
    if (limit.pace !== undefined)
      out.target = Math.min(out.target, approach(limit.pace, NARROWS.pace * pm, brake));
    if (limit.stop === undefined) return false;
    out.target = Math.min(out.target, approach(limit.stop, 0, brake));
    out.cap = Math.min(out.cap, Math.max(0, limit.stop) / dt);
    if (!this.holds(m)) return false;
    diagnostics?.hold(m, 'narrow');
    return true;
  }
  /** Whether it waits at a stop, which is nothing to turn round for. */
  holds(m: Mover): boolean {
    return (this.limits.get(m)?.stop ?? Infinity) <= 0.5 * this.life.perMeter;
  }
}

/** Whether one way may drive in. */
const open = (run: Run, way: number) =>
  run.holding === undefined &&
  run.narrow.held?.[way] === undefined &&
  (!run.placed || !run.shape?.shared || (run.turn !== 0 && side(run.turn) === way));

export class Narrows {
  private readonly owners = new Map<string, readonly Narrow[]>();
  private readonly runs = new Map<string, Run>();
  /** Changes whenever what stands in the way does. */
  version = 0;

  /** Whether there is anything to do for them at all. */
  get size() {
    return this.runs.size;
  }

  /**
   * All that `owner` has in the way now, instead of what it had: call it again whenever that changes,
   * or each step, which costs nothing while it stays the same.
   */
  set(owner: string, narrows: readonly Narrow[]) {
    const had = this.owners.get(owner) ?? [];
    if (
      had.length === narrows.length &&
      narrows.every(
        (n, i) =>
          had[i]!.id === n.id &&
          same(had[i]!, n) &&
          had[i]!.turns?.least === n.turns?.least &&
          had[i]!.turns?.most === n.turns?.most &&
          had[i]!.waits === n.waits &&
          had[i]!.lets === n.lets &&
          had[i]!.checks === n.checks &&
          had[i]!.held?.[0] === n.held?.[0] &&
          had[i]!.held?.[1] === n.held?.[1],
      )
    )
      return;
    // Its own copies: a caller may go on using the same array.
    if (narrows.length)
      this.owners.set(
        owner,
        narrows.map((n) => ({ ...n, turns: n.turns && { ...n.turns } })),
      );
    else this.owners.delete(owner);
    for (const [id, run] of this.runs) {
      const wanted = this.wanted(id)?.narrow;
      run.leaving = !wanted || !same(wanted, run.narrow);
      if (!run.leaving) run.narrow = wanted!;
    }
    for (const { id } of narrows) if (!this.runs.has(id)) this.start(id);
  }

  /** Every one there is, or is to be as soon as the street is clear. */
  *all(): Generator<Narrow, void, void> {
    for (const narrows of this.owners.values()) yield* narrows;
  }

  /** How one is doing; undefined where no loaded tile has its street. */
  get(id: string): NarrowState | undefined {
    const run = this.runs.get(id),
      { live, shape } = run ?? {};
    if (!run || !live || !shape) return;
    return {
      placed: run.placed,
      fits: live.suits && shape.fits,
      may: run.placed || !!run.may,
      shared: shape.shared,
      turn: run.turn,
      waiting: [...run.waiting],
      inside: [...run.inside],
      stops: [...shape.stops],
      checking: [run.checking[0]?.m, run.checking[1]?.m],
    };
  }

  /** All that `owner` had in the way is gone at once, whoever is there. */
  drop(owner: string) {
    this.owners.delete(owner);
    for (const [id, run] of this.runs) if (run.owner === owner) this.end(id, run);
  }
  /** Nobody has anything in the way any more. */
  clear() {
    this.owners.clear();
    for (const [id, run] of this.runs) this.end(id, run);
  }

  private wanted(id: string): Pick<Run, 'owner' | 'narrow'> | undefined {
    for (const [owner, narrows] of this.owners) {
      const narrow = narrows.find((n) => n.id === id);
      if (narrow) return { owner, narrow };
    }
  }
  private start(id: string) {
    const wanted = this.wanted(id);
    if (!wanted) return;
    this.runs.set(id, {
      ...wanted,
      leaving: false,
      placed: false,
      rest: 0,
      turn: 0,
      last: 0,
      next: 0,
      since: 0,
      asked: [undefined, undefined],
      waiting: [0, 0],
      inside: [0, 0],
      checking: [undefined, undefined],
      checked: new WeakSet(),
      sites: new Map(),
    });
  }

  /** The outlines of all that stand in a street now, [lng, lat], for vehicles to keep out of. */
  *rings(): Generator<[number, number][], void, void> {
    for (const { placed, live } of this.runs.values())
      if (placed && live)
        yield live.polygon[0]!.map(({ x, y }) =>
          tileToLngLat(live.life.tile, {
            x: x * live.life.perMeter,
            y: y * live.life.perMeter,
          }),
        );
  }

  /** What an owner has in the way in a tile now, m, for whoever is no vehicle. */
  *closed(life: TileLife, owner: string): Generator<Body, void, void> {
    for (const { placed, owner: by, narrow, sites } of this.runs.values()) {
      const site = placed && by === owner && sites.get(life);
      if (!site) continue;
      const { length, across } = narrow,
        [hx, hy] = narrow.heading,
        right = (across[0] + across[1]) / 2;
      yield {
        ...{ x: site.x / life.perMeter - hy * right, y: site.y / life.perMeter + hx * right },
        ...{ hx, hy, length, width: across[1] - across[0] },
      };
    }
  }

  /**
   * Find their streets in the tiles there are now. A tile that comes in, `fresh`, brings vehicles of
   * its own that know nothing of what stands there; nobody has seen them yet, so they make way.
   */
  attach(world: NarrowWorld, fresh?: (life: TileLife) => boolean) {
    const { tiles } = world;
    for (const run of this.runs.values()) {
      for (const [life, site] of run.sites)
        if (!tiles.includes(life)) {
          if (site) this.detach(site);
          run.sites.delete(life);
        }
      let live: Site | undefined;
      for (const life of tiles) {
        let site = run.sites.get(life);
        if (site === undefined) {
          const road = findRoad(life, run.narrow);
          if (road) {
            const polygon = ringOf(life, road, run.narrow);
            site = {
              ...road,
              run,
              life,
              polygon,
              obstacle: obstacleOf(polygon),
              suits: suits(life, road, run.narrow),
            };
          } else site = null;
          run.sites.set(life, site);
          if (site) {
            (life.narrows ??= new TileNarrows(life)).add(site);
            if (run.placed && fresh?.(life)) this.empty(site, world);
          }
        }
        if (site && world.owns(life, { x: site.x, y: site.y })) live = site;
      }
      if (live !== run.live) {
        run.live = live;
        run.shaping = undefined;
        if (run.placed) this.version++;
      }
      if (live && !run.shape)
        this.shape(run, live, world.leaps ? NARROWS.hurry : run.narrow.tight ? NARROWS.asked : 1);
    }
  }
  /** Work out how everyone gets past, so many kinds a step, or at once where nobody saw the street yet. */
  private shape(run: Run, site: Site, kinds: number) {
    run.shaping ??= shapeOf(site);
    do {
      const { done, value } = run.shaping.next();
      if (!done) continue;
      run.shape = value ?? undefined;
      run.shaping = undefined;
      return;
    } while (--kinds > 0 || site.life.present < NARROWS.unseen);
  }
  private detach(site: Site) {
    const narrows = site.life.narrows!;
    narrows.remove(site);
    if (narrows.empty) site.life.narrows = undefined;
  }

  /** Whose turn it is and who waits, from where everyone is now; and whatever may come or go does. */
  step(world: NarrowWorld) {
    this.attach(world);
    for (const life of world.tiles) life.narrows?.limits.clear();
    for (const [id, run] of this.runs) {
      const { live: site, shape } = run;
      if (site && shape) this.stepOne(run, site, shape, world);
      else run.waiting = run.inside = [0, 0];
      // Nobody is there to be moved aside by its going, or it has gone.
      if (run.leaving && !(run.placed && site)) this.end(id, run);
    }
  }

  private end(id: string, run: Run) {
    if (run.placed) this.version++;
    this.runs.delete(id);
    for (const site of run.sites.values()) if (site) this.detach(site);
    // It may stand elsewhere from now on.
    this.start(id);
  }

  private stepOne(run: Run, site: Site, shape: Shape, world: NarrowWorld) {
    const { clock } = world;
    if (run.placed && !run.leaving) run.holding = undefined;
    else if (!(run.may = this.mayChange(run, site, shape, world))) {
      // It couldn't stand there anyway, so nobody waits for it.
      run.holding = undefined;
      run.waiting = run.inside = [0, 0];
      if (run.narrow.waits && run.narrow.lets) this.keepBack(run.narrow.lets, site, shape, world);
      return;
    }
    let traffic = this.survey(site, shape, world);
    if (!run.placed || run.leaving) {
      const unseen = !world.shown || world.leaps || world.unseen(site.life, zoneOf(site, shape));
      // Where one goes in full view, whoever goes round it would hop back into their lane.
      const empties = !run.leaving || (run.placed && !!world.leaps);
      if (unseen && empties) {
        this.empty(site, world);
        traffic = this.survey(site, shape, world);
      }
      if (unseen ? !empties || cleared(traffic, shape) : emptied(traffic, shape)) {
        this.version++;
        run.placed = !run.leaving;
        run.holding = undefined;
        run.turn = run.last = run.next = 0;
        for (const at of run.sites.values()) at?.life.narrows!.rebend();
        if (run.leaving) return;
      } else if (run.holding === undefined) {
        if (clock >= run.rest) run.holding = clock;
      } else if (clock - run.holding > NARROWS.patience.hold) {
        // Something in there won't move on: let the others go for a while.
        run.holding = undefined;
        run.rest = clock + NARROWS.patience.rest;
      }
      if (run.holding !== undefined && run.turn) {
        run.last = run.turn;
        run.turn = run.next = 0;
      }
    }
    // Nobody moves while vehicles are hidden, and then nothing changes about whose turn it is.
    if (!world.shown) return;
    if (run.placed && shape.shared && run.holding === undefined)
      this.takeTurns(run, site.life, traffic, shape, clock);
    this.limit(run, site, shape, traffic, clock);
  }

  /** Has whoever comes along `heading` stop where they will have to once it is there. */
  private keepBack(lets: ReadonlySet<Mover>, site: Site, shape: Shape, world: NarrowWorld) {
    for (const p of this.survey(site, shape, world).coming[0])
      if (!lets.has(p.m) && canStop(p))
        site.life.narrows!.limits.set(p.m, { stop: p.ahead * site.life.perMeter });
  }

  /** Whether it could come or go where it is, once nobody is there. */
  private mayChange(run: Run, site: Site, shape: Shape, world: NarrowWorld): boolean {
    if (run.leaving) return true;
    if (!site.suits || !shape.fits || run.narrow.waits) return false;
    const { perMeter: pm } = site.life;
    if (world.afloat?.(site.life, { x: site.x / pm, y: site.y / pm }, run.narrow.length))
      return false;
    // Two are never so close that the queue for one stands in the other, whichever tile it is in.
    for (const other of this.runs.values()) {
      if (other === run || !other.live || !other.shape) continue;
      if (!other.placed && other.holding === undefined) continue;
      const [hx, hy] = run.narrow.heading,
        p = lngLatToTile(site.life.tile, ...other.narrow.at),
        [dx, dy] = [p.x - site.x, p.y - site.y].map((d) => d / site.life.perMeter) as [number, number], // prettier-ignore
        aside = Math.abs(dy * hx - dx * hy);
      if (aside > halfRoad(site.life, site.line)) continue;
      if (Math.hypot(dx, dy) < Math.max(...other.shape.stops) + Math.max(...shape.stops) + NARROWS.apart) return false; // prettier-ignore
    }
    if (!parkedIn(site.life, site.polygon)) return true;
    // Whoever is parked there stays for good, unless nobody sees them go.
    if (world.shown && !world.leaps && !world.unseen(site.life, zoneOf(site, shape))) return false;
    dropParked(site);
    return true;
  }

  /** Take whoever it would move aside off the street, and whoever is parked in the way. */
  private empty(site: Site, world: NarrowWorld) {
    const { shape } = site.run;
    if (!shape) return;
    dropParked(site);
    const { inside, past } = this.survey(site, shape, world, true);
    for (const way of [0, 1] as const)
      for (const { m } of [...inside[way], ...past[way].filter((p) => !back(p, way, shape))])
        world.drop(site.life, m);
  }

  /**
   * Where all vehicles by it are, nearest its middle first. With `all`, even those not out now or
   * too far out of view to move. Else some of these go, as nobody sees them.
   */
  private survey(site: Site, { stops }: Shape, world: NarrowWorld, all = false): Traffic {
    const { life, line, sign } = site,
      { perMeter: pm } = life;
    const traffic: Traffic = { coming: [[], []], inside: [[], []], past: [[], []] };
    const hidden: Mover[] = [];
    for (const m of life.movers) {
      if (m.kind !== 'vehicle' || !m.vehicle) continue;
      const half = lengthOf(m) / 2,
        v = (m.v ?? m.speed) / pm;
      let dir = m.dir,
        t: number;
      if (m.line === line) t = (dir * (life.alongLine(m) - site.along)) / pm;
      else {
        // On its way in from another line.
        const exit = exitOf(m);
        if (exit === undefined || exit < 0 || exit >> 1 !== line) continue;
        const along = life.alongLine(m),
          left = (m.dir === 1 ? life.lineLength(m.line) - along : along) / pm;
        if (left > NARROWS.look) continue;
        dir = exit & 1 ? -1 : 1;
        const vertex = life.geo.starts[m.line + (m.dir === 1 ? 1 : 0)]! - (m.dir === 1 ? 1 : 0);
        t = (dir * (life.directedExit(exit, vertex).along - site.along)) / pm - left;
      }
      const way = side((sign * dir) as Way),
        ahead = -stops[way] - t - half;
      const where =
        ahead >= -NARROWS.past ? 'coming' : t - half < stops[1 - way]! ? 'inside' : 'past';
      if (where === 'coming' && ahead > NARROWS.look) continue;
      if (!world.owns(life, m)) continue;
      const out = all || world.out(life, m);
      if (!out || (!all && !world.moves(life, m))) {
        // In there it might face someone once it moves again, and just past it whoever comes out
        // would stop on top of it. One that isn't out at all goes from before the stops too: whoever
        // is behind it would stand there for no reason to be seen.
        const near =
          m.line === line && (where !== 'past' || t - half < stops[1 - way]! + NARROWS.look);
        if (world.shown && (where === 'inside' || (near && (!out || where === 'past'))))
          hidden.push(m);
        continue;
      }
      traffic[where][way].push({ m, t, half, v, ahead });
    }
    for (const m of hidden) world.drop(life, m);
    for (const ways of Object.values(traffic))
      for (const way of ways) way.sort((a, b) => b.t - a.t);
    return traffic;
  }

  private takeTurns(run: Run, life: TileLife, traffic: Traffic, shape: Shape, clock: number) {
    const { turns = NARROWS.turns, held } = run.narrow,
      { least, most } = turns,
      { coming, inside } = traffic;
    // Whoever stands by the street or couldn't go on beyond it doesn't need the turn.
    const wants = [0, 1].map((way) => {
      const first = coming[way]![0];
      return (
        !!first &&
        held?.[way] === undefined &&
        first.ahead < NARROWS.gap &&
        !standsBy(life, first.m) &&
        !beyondFull(first, traffic, way, shape)
      );
    });
    for (const way of [0, 1])
      if (!wants[way]) run.asked[way] = undefined;
      else run.asked[way] ??= clock;
    const urgent = [0, 1].map(
      (way) => held?.[way] === undefined && coming[way]!.some(({ m }) => hurries(m)),
    );
    if (run.turn) {
      const own = side(run.turn),
        other = 1 - own,
        age = clock - run.since;
      if (
        held?.[own] !== undefined ||
        (urgent[other] && !urgent[own] && !inside[own].some(({ m }) => hurries(m))) ||
        (wants[other] && !urgent[own] && (age >= most || (age >= least && !wants[own])))
      ) {
        run.last = run.turn;
        run.next = held?.[own] !== undefined && !wants[other] ? 0 : (-run.turn as Way);
        run.turn = 0;
      }
    }
    if (run.turn) return;
    // Whoever can't stop any more still goes, and is waited for like those who are in already.
    const { last } = run;
    if (inside[0].length + inside[1].length) return;
    if (last && !coming[side(last)].every(canStop)) return;
    let next = run.next;
    if (next && held?.[side(next)] !== undefined) next = 0;
    if (!next) {
      const [a, b] = run.asked;
      if (urgent[0] !== urgent[1]) next = urgent[0] ? 1 : -1;
      else if (a !== undefined || b !== undefined) {
        // First come, first served; of two at once, the nearer.
        const first =
          (a ?? Infinity) - (b ?? Infinity) ||
          (coming[0][0]?.ahead ?? 0) - (coming[1][0]?.ahead ?? 0);
        next = first > 0 ? -1 : 1;
      }
    }
    if (!next) return;
    run.turn = next;
    run.next = run.last = 0;
    run.since = clock;
    run.asked[side(next)] = undefined;
  }

  /** Tell everyone near how far to go and how fast. */
  private limit(run: Run, site: Site, shape: Shape, traffic: Traffic, clock: number) {
    const { limits } = site.life.narrows!,
      { perMeter: pm } = site.life;
    const set = (m: Mover, stop: number | undefined, pace: number | undefined) => {
      const had = limits.get(m);
      limits.set(m, {
        stop: least(had?.stop, stop === undefined ? undefined : stop * pm),
        pace: least(had?.pace, pace === undefined ? undefined : pace * pm),
      });
    };
    for (const way of [0, 1] as const) {
      const goes = open(run, way),
        back = run.narrow.held?.[way] ?? 0,
        // Before it is there, anyone passes; then those who can't stop when their turn ends.
        late =
          !run.placed ||
          run.narrow.held?.[way] !== undefined ||
          (run.turn === 0 && run.last !== 0 && side(run.last) === way);
      let waiting = 0;
      if (!goes || run.checking[way]?.m !== traffic.coming[way][0]?.m)
        run.checking[way] = undefined;
      traffic.coming[way].forEach((p, i) => {
        const held = goes
            ? i === 0 &&
              (beyondFull(p, traffic, way, shape) ||
                !!(run.placed && lookedAt(run, way, traffic.coming[way], clock)))
            : !late || canStop(p),
          // Farther back they stop as well as they can.
          stop = back
            ? Math.min(p.ahead, Math.max(p.ahead - back, braking(p) / NARROWS.hardBrake))
            : p.ahead;
        set(p.m, held ? stop : undefined, run.placed ? Math.max(0, p.ahead) : undefined);
        if (p.v < NARROWS.standing && (!goes || held || i > 0)) waiting++;
      });
      run.waiting[way] = waiting;
      run.inside[way] = traffic.inside[way].length;
      if (run.placed) for (const { m } of traffic.inside[way]) set(m, undefined, 0);
    }
  }
}

/**
 * Whether the first in line of a way still has to stand there to be looked at. Whoever is on the way in
 * by now goes on, and so does everyone in a long line, or before somebody in a hurry.
 */
function lookedAt(run: Run, way: number, line: readonly Passer[], clock: number): boolean {
  const { checks } = run.narrow,
    { checked, checking } = run,
    p = line[0]!;
  if (!checks || checked.has(p.m)) return false;
  const now = checking[way];
  const done = now ? clock >= now.until : line.length > checks.queue;
  if (done || !canStop(p) || line.some(({ m }) => hurries(m))) {
    checked.add(p.m);
    checking[way] = undefined;
    return false;
  }
  if (!now && p.v < NARROWS.standing && p.ahead < NARROWS.checked) {
    const [least, most] = checks.seconds;
    checking[way] = { m: p.m, until: clock + least + (most - least) * sample(seedOf(p.m), 0, 83) };
  }
  return true;
}

const least = (a: number | undefined, b: number | undefined) =>
  a === undefined ? b : b === undefined ? a : Math.min(a, b);

/** How far it goes until it stands, m. */
const braking = ({ m, v }: Passer) => (v * v) / (2 * kinematicsOf(m.vehicle).brake);
/** Whether a vehicle can stop before its line without standing on the brake. */
const canStop = ({ m, v, ahead }: Passer) =>
  (v * v) / (2 * kinematicsOf(m.vehicle).brake * NARROWS.hardBrake) <= ahead + NARROWS.hardMargin;
/** Whether one that has passed it is all back in its lane. */
const back = ({ t, half }: Passer, way: number, { ends }: Shape) => t - half >= ends[way]!;
/** Whether it moves nobody aside to come or go now. */
const cleared = ({ inside, past }: Traffic, shape: Shape) =>
  !inside[0].length &&
  !inside[1].length &&
  past.every((way, i) => way.every((p) => back(p, i, shape)));
/** The same, and nobody drives into it before they can stop. */
const emptied = (traffic: Traffic, shape: Shape) =>
  traffic.coming.every((way) => way.every(canStop)) && cleared(traffic, shape);

/** Whether someone standing beyond it would keep a vehicle from getting out again. */
function beyondFull({ ahead, half }: Passer, traffic: Traffic, way: number, { stops }: Shape) {
  if (ahead > NARROWS.keepClear.look) return false;
  const out = stops[1 - way]! + 2 * half + NARROWS.keepClear.room;
  return (['inside', 'past'] as const).some((where) =>
    // Whoever is only just setting off from the stop is not in the way.
    traffic[where][way]!.some(
      (p) => p.v < NARROWS.standing && p.t + p.half > 0 && p.t - p.half < out,
    ),
  );
}

/** All that is between the stops or not back in its lane yet, and the longest vehicles partly there. */
const zoneOf = ({ life, x, y, run }: Site, { stops, ends }: Shape): Body => {
  const [hx, hy] = run.narrow.heading,
    before = Math.max(stops[0], ends[1]),
    after = Math.max(stops[1], ends[0]),
    middle = (after - before) / 2;
  return {
    x: x / life.perMeter + hx * middle,
    y: y / life.perMeter + hy * middle,
    hx,
    hy,
    length: before + after + 2 * Math.max(...CRAFTS.map((kind) => VEHICLES[kind].length)),
    width: 2 * Math.max(...run.narrow.across.map(Math.abs)) + 2 * NARROWS.edge.more,
  };
};

function dropParked({ life, polygon }: Site) {
  for (let i = life.parked.length - 1; i >= 0; i--)
    if (bodyHitsPolygon(parkedBody(life, life.parked[i]!), polygon)) life.parked.splice(i, 1);
}
