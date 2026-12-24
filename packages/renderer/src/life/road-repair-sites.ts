/**
 * Where the city digs up a street on a day (SPEC.md §4 "Street works"). Each of the finest tiles
 * decides alone, from the day and its own place, so every visitor finds the same crews whatever
 * loaded first and from wherever they came. A crew works its way along its streets, section by
 * section: whoever comes back a month later finds it there again, further on.
 */
import {
  lngLatToTile,
  TILE_EXTENT,
  tileToLngLat,
  type EmergencyTarget,
  type ProcessionRoute,
} from '@atlas/shared';
import { laneLayout, PARKED } from './config';
import { complete } from './cooperate';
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
  /**
   * After so many days the same tiles dig in the same streets again: as many as a month has here
   * (`LifeEnv.ahead`), so whoever picks the next one finds the crew they saw. Two and three go into
   * it, so that streets take turns across its end as well.
   */
  round: 30,
  /** The narrowest that lets a truck by, and from where on cars park along it, m. */
  width: [6, PARKED.minWidth],
  /** How far it may stray from a straight line beside the crew, m. */
  strays: 0.3,
  /**
   * How far they keep from junctions, lights and rails either way from their middle, m, so that a few
   * more cars can wait their turn than have to (`NARROWS.site`), and none of them on the rails.
   */
  queue: 48,
  /** Between two places looked at along a street, m, and how many are looked at in one go. */
  every: 4,
  breath: 15,
  /** How much of a lane they repair in a day, m, and how much of it one patch covers at most. */
  section: 8,
  joined: 48,
  /**
   * Into how many lists a tile's streets go that they work on by turns, a day each; and with how
   * many sections one is long enough that there is something to get on with.
   */
  streets: 3,
  least: 3,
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

/** Where a crew fits: a piece of one lane, and what they dig up there in a day. */
export type Section = {
  seed: number;
  /** The middle of what is fenced off, on the center line, in the tile's units. */
  x: number;
  y: number;
  /** Along the street, so that the lane on its right is the one dug up: x east and y south. */
  hx: number;
  hy: number;
  /** The street's width, and how long the dig is, m. */
  width: number;
  dig: number;
  /** Neighbors of the same row lie in line, so that one patch can cover them. */
  row: number;
  /** Which of the tile's lines it is on, m from the line's start, and which way that lane goes. */
  line: number;
  at: number;
  side: 1 | -1;
};
export type RepairSite = Omit<Section, 'row' | 'line' | 'at' | 'side'> & {
  /** Its day, its tile and its place there. */
  id: string;
  /** How long all that is fenced off is, m. */
  length: number;
  section: Section;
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

/** Which day of a round one is. */
const slotOf = (day: number) =>
  ((day % REPAIR_SITES.round) + REPAIR_SITES.round) % REPAIR_SITES.round;
const DRAWS = Array.from(
  { length: REPAIR_SITES.round },
  (_, slot) => seedOf(`repairs/${slot}`) / 0x1_0000_0000,
);
/**
 * Whether a tile has a crew on a day. All tiles draw from one even spread (Roberts' R2 sequence)
 * that starts elsewhere every day of a round, not each from its own hash: so there are about as many
 * in any view, where chance alone would crowd one and leave the next without.
 */
export function digsOn({ x, y }: { x: number; y: number }, day: number, share: number) {
  const drawn = DRAWS[slotOf(day)]! + x * 0.7548776662466927 + y * 0.5698402909980532;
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
/** m from a street's start, and on which side of it. */
type Place = { at: number; side: Side };
/** A piece of street between two junctions, say, with room for a crew at some of its places. */
type Stretch = { seed: number; line: number; quiet: 0 | 1; places: Place[] };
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

/**
 * The sections of a stretch, in the order in which they get their turn: along one lane from end to
 * end, the way its traffic goes, then back along the other. `rows` counts on through the tile.
 */
function* sectionsOf(
  life: TileLife,
  { line, places }: Stretch,
  rows: { count: number },
): Generator<void, Section[], void> {
  const { section, every, joined, dig } = REPAIR_SITES,
    { perMeter } = life;
  const road = lineOf(life, line),
    width = life.geo.widths[line]!;
  const out: Section[] = [];
  for (const side of SIDES) {
    const lane = places.filter((place) => place.side === side);
    if (side < 0) lane.reverse();
    let [first, last] = [NaN, NaN];
    for (const { at } of lane) {
      if (Math.abs(at - last) < section) continue;
      const way = straightAt(road, at, LONGEST / 2, perMeter)!;
      const place = { ...pointAt(road, at), hx: way.x * side, hy: way.y * side, width };
      // For the longest dig, whatever this one gets.
      const fits = narrowFits(life, narrowOf(life, { id: '', ...place, length: LONGEST }));
      yield;
      if (!fits) continue;
      const long = Math.abs(at - first) + section;
      const goesOn =
        Math.abs(at - last) < section + every &&
        long <= joined &&
        straightAt(road, (at + first) / 2, long / 2, perMeter);
      if (!goesOn) {
        first = at;
        rows.count++;
      }
      last = at;
      const seed = seedOf(`${Math.round(place.x)}/${Math.round(place.y)}/${side}/${life.geo.lineIds![line]}`); // prettier-ignore
      out.push({
        ...{ ...place, seed, row: rows.count },
        ...{ line, at, side },
        dig: between(() => sample(seed, 0, 3), dig),
      });
    }
  }
  return out;
}
/** Every stretch of public two-way street in a tile with places for a crew, busy ones first. */
function* stretchesIn(life: TileLife): Generator<void, Stretch[], void> {
  const { geo, perMeter } = life;
  let looks = 0;
  const { width, every, queue, clear, breath } = REPAIR_SITES;
  const streets = new Set(geo.peddlerStreetIds);
  // They lay asphalt: a dirt road is none of theirs.
  for (const id of geo.dirtLineIds ?? []) streets.delete(id);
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
    yield;
    for (const line of lines) {
      const road = lineOf(life, line),
        wide = geo.widths[line]!;
      let stretch: Stretch | undefined;
      for (let at = LONGEST; at <= road.along.at(-1)! - LONGEST; at += every) {
        if (
          life.junctionIndex.near(line, at * perMeter, queue * perMeter) ||
          life.signals.near(line, at * perMeter, queue * perMeter) ||
          life.railCrossings.near(line, at * perMeter, queue * perMeter)
        ) {
          stretch = undefined;
          continue;
        }
        const p = pointAt(road, at),
          way = straightAt(road, at, LONGEST / 2, perMeter);
        if (!way) continue;
        if (++looks % breath === 0) yield;
        const body = (beyond: number): Body => ({
          ...{ ...p, hx: way.x, hy: way.y },
          ...{ length: (LONGEST + 2 * beyond) * perMeter, width: wide * perMeter },
        });
        if (occupied(life, body(clear.bridge), rivers)) continue;
        if (!stretch) {
          const id = `${geo.lineIds![line]}/${Math.round(p.x)}/${Math.round(p.y)}`;
          const quiet = geo.kinds[line]! >= LifeLine.roadMinor ? 1 : 0;
          out.push((stretch = { seed: seedOf(id), line, quiet, places: [] }));
        }
        for (const side of SIDES)
          if (clearOfWalls({ ...body(0), hx: way.x * side, hy: way.y * side }, perMeter, walls))
            stretch.places.push({ at, side });
      }
    }
  }
  // Where several of its streets carry more traffic they keep to those: they wear out first, and
  // there someone comes along to wait their turn. Otherwise in a shuffled order.
  return out.sort((a, b) => a.quiet - b.quiet || a.seed - b.seed || a.line - b.line);
}

/** The sections of a tile's streets, dealt out to a few lists. */
type Lists = readonly (readonly Section[])[];
const found = new WeakMap<TileLife['geo'], Lists>();
/** Whether it is known by now where in a tile there is room for a crew. */
export const lookedAround = ({ geo }: TileLife) => found.has(geo);
/**
 * Finds the streets of a tile that they work on, and every section there. It takes a tenth of a
 * second or so, so it stops for a breath now and then. It goes by the tile alone: what comes later
 * (`KeptClear`) changes nothing for the crews that aren't in the way of it.
 */
export function* lookAround(life: TileLife): Generator<void, Lists, void> {
  const saved = found.get(life.geo);
  if (saved) return saved;
  const { streets, least } = REPAIR_SITES;
  const rows = { count: 0 };
  const some: Section[][] = [],
    few: Section[][] = [];
  let busy = 0;
  for (const stretch of yield* stretchesIn(life)) {
    if (stretch.quiet && busy > 1 && some.length >= streets) break;
    const sections = yield* sectionsOf(life, stretch, rows);
    if (sections.length >= least) {
      some.push(sections);
      if (!stretch.quiet) busy++;
    } else if (sections.length) few.push(sections);
  }
  const all = some.length ? some : few;
  const lists = Array.from({ length: Math.min(streets, all.length) }, (_, list) =>
    all.filter((_, i) => i % streets === list).flat(),
  );
  found.set(life.geo, lists);
  return lists;
}

/** Whose turn it is on each day of a round, and how often it is each list's in one. */
type Turns = { share: number; days: ({ list: number; nth: number } | undefined)[]; made: number[] };
const turns = new WeakMap<TileLife['geo'], Turns>();
function turnsOf({ tile, geo }: TileLife, lists: Lists, share: number): Turns {
  const saved = turns.get(geo);
  if (saved?.share === share) return saved;
  const start = seedOf(`${tile.x}/${tile.y}`) & 1023,
    made = lists.map(() => 0);
  // They work on another list each day, and rest a day where there is only one: nobody digs up
  // again tomorrow the street they closed today. A round is a multiple of either.
  const days = Array.from({ length: REPAIR_SITES.round }, (_, day) => {
    const list = (start + day) % Math.max(2, lists.length);
    return list < lists.length && digsOn(tile, day, share) ? { list, nth: made[list]!++ } : undefined; // prettier-ignore
  });
  const out = { share, days, made };
  turns.set(geo, out);
  return out;
}

/** The sections of each list by turn: where nobody may dig, another one of the same list instead. */
type Open = { kept: KeptClear; lists: readonly (readonly (Section | undefined)[])[] };
const open = new WeakMap<TileLife['geo'], Open>();
function openIn(life: TileLife, lists: Lists, kept: KeptClear): Open['lists'] {
  const saved = open.get(life.geo);
  if (saved?.kept.routes === kept.routes && saved.kept.targets === kept.targets) return saved.lists;
  const off = inTheWay(life, kept);
  const out = lists.map((list) => {
    const closed = new Set(list.filter(off)),
      free = list.filter((section) => !closed.has(section));
    // One whose turn isn't soon again. Without any they rest.
    const instead = (i: number) => free[(i + (free.length >> 1)) % free.length];
    return list.map((section, i) => (closed.has(section) ? instead(i) : section));
  });
  open.set(life.geo, { kept: { ...kept }, lists: out });
  return out;
}
/** The ground that the city's events need, and from where to where each part of it reaches. */
type Grounds = { ring: ReturnType<typeof trafficRings>[number]; box: ReturnType<typeof boundsOf> }[]; // prettier-ignore
const grounds = new WeakMap<KeptClear['routes'], Grounds>();
function groundsOf(routes: KeptClear['routes']): Grounds {
  const saved = grounds.get(routes);
  if (saved) return saved;
  const out = routes
    .flatMap(trafficRings)
    .map((ring) => ({ ring, box: boundsOf(ring.map(([x, y]) => ({ x, y }))) }));
  grounds.set(routes, out);
  return out;
}
/** Whether a crew at a place would be in the way of an event or an emergency crew. */
function inTheWay({ tile, perMeter }: TileLife, kept: KeptClear) {
  const { clear } = REPAIR_SITES;
  const inTile = (at: readonly [number, number]) => lngLatToTile(tile, ...at);
  // Only what is in the tile, or beside it.
  const [west, north] = tileToLngLat(tile, { x: 0, y: 0 }),
    [east, south] = tileToLngLat(tile, { x: TILE_EXTENT, y: TILE_EXTENT });
  const events = groundsOf(kept.routes)
    .filter(({ box }) => box[0] < east && box[2] > west && box[1] < north && box[3] > south)
    .map(({ ring }) => wallOf([ring.map(inTile)]));
  const stations = [...(kept.targets?.values() ?? [])]
    .filter(({ kind }) => kind !== 'building')
    .map(({ at }) => inTile(at));
  return ({ x, y, hx, hy, width }: Section) =>
    stations.some((s) => Math.hypot(s.x - x, s.y - y) < clear.station * perMeter) ||
    meets(
      { x, y, hx, hy, length: (LONGEST + 2 * clear.event) * perMeter, width: width * perMeter },
      events,
    );
}

/** What says where a tile's crews are; `share` as in `digsOn`. */
export type Rules = { share: number; kept: KeptClear };
/** The section each of some days is for, from the first one up to the last. */
export function* visits(
  life: TileLife,
  [from, to]: readonly [from: number, to: number],
  { share, kept }: Rules,
) {
  if (life.tile.z !== REPAIR_SITES.tileZoom) return;
  const lists = complete(lookAround(life)),
    { days, made } = turnsOf(life, lists, share),
    sections = openIn(life, lists, kept);
  for (let day = from; day <= to; day++) {
    const slot = slotOf(day),
      turn = days[slot];
    if (!turn) continue;
    const list = sections[turn.list]!,
      visits = made[turn.list]!,
      round = (day - slot) / REPAIR_SITES.round;
    // With a single place to go to they come every other time: a month later the asphalt is new.
    if (round % 2 && list.every((section) => section === list[0])) continue;
    // The next one each time, and on to the first after the last. If a round of them came out at
    // the same place again they leave one out, so that a month later they are further on.
    const each = visits % list.length ? visits : visits + 1;
    const section = list[(round * each + turn.nth) % list.length];
    if (section) yield { day, section };
  }
}

/** Where a tile's crew digs on a day, if it has one and there is room anywhere. */
export function repairSite(
  life: TileLife,
  day: number,
  share: number,
  kept: KeptClear,
): RepairSite | undefined {
  const { tile } = life;
  if (!digsOn(tile, day, share)) return;
  for (const { section } of visits(life, [day, day], { share, kept })) {
    const { row: _row, line: _line, at: _at, side: _side, ...place } = section;
    return {
      ...place,
      id: `repair/${day}/${tile.x}/${tile.y}/${Math.round(place.x)}/${Math.round(place.y)}`,
      seed: seedOf(`${day}/${tile.x}/${tile.y}`),
      length: place.dig + REPAIR_SITES.around,
      section,
    };
  }
}

/**
 * What a tile's crews have repaired from one day to another, in runs of neighbors: those in a row
 * that `of` makes the same of by the day it was last dug up there. Where that is undefined, there
 * is nothing.
 */
export function repaired<T>(
  life: TileLife,
  dates: readonly [from: number, to: number],
  rules: Rules,
  of: (day: number, section: Section) => T | undefined,
): { first: Section; last: Section; as: T }[] {
  const days = new Map<Section, number>();
  for (const { day, section } of visits(life, dates, rules)) days.set(section, day);
  const out: { first: Section; last: Section; as: T }[] = [];
  for (const list of days.size ? complete(lookAround(life)) : []) {
    let run: (typeof out)[number] | undefined;
    for (const section of list) {
      const day = days.get(section),
        as = day === undefined ? undefined : of(day, section);
      if (as !== undefined && run?.as === as && run.last.row === section.row) run.last = section;
      else {
        run = as === undefined ? undefined : { first: section, last: section, as };
        if (run) out.push(run);
      }
    }
  }
  return out;
}
