/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, a yard of road machines, fields that tractors work, a road that
 * isn't open yet, and a power station with its lines. Traced from satellite pictures in the city's
 * pack (`grounds/`) and put together by the pipeline, trees and bunkers too. Zod-free: the tile
 * worker checks it with `isGrounds`.
 */
type Place = [lng: number, lat: number];

/** An oval on the ground: its middle, half as long and as wide as it is, m, and which way its length lies, radians from east round through south. */
export type Oval = [lng: number, lat: number, long: number, wide: number, way: number];
export type GolfHole = {
  par: number;
  /** From the tee to the middle of the green, along the fairway. */
  line: Place[];
  green: Oval;
};
export type GolfCourse = {
  id: string;
  /** All that is mown or planted for it, not closed: the last corner is not the first again. */
  outline: Place[];
  /** How wide its fairways are, m. */
  wide: number;
  holes: GolfHole[];
  bunkers: Oval[];
  /** The driving range, and the line that people hit from, looking at it from its first end on the left. */
  range?: { ring: Place[]; mats: [Place, Place] };
  /** The club's roofs, and how high they are, m. */
  roofs: { ring: Place[]; high: number }[];
  /** Where a tree stands, how high it is and how wide its crown, m. */
  trees: [lng: number, lat: number, high: number, crown: number][];
};
export type Pond = {
  ring: Place[];
  /** The year it was dug, where satellites saw that; without one it is older than today's map. */
  from?: number;
};
/** Where a city brings its garbage: trucks tip it along a line, and bulldozers push it over the edge. */
export type Landfill = {
  id: string;
  /** All of its ground that is bare, not closed; and of that the covered heap, and where only earth is dug. */
  yard: Place[];
  heap: Place[];
  pit?: Place[];
  /** From the end of the road that leads there to where its trucks turn round. */
  way: Place[];
  /** Where they back up to, from its near end on; what they tip lies on the side of the heap, so deep, m. */
  face: [Place, Place];
  deep: number;
  /** Where a second bulldozer pushes earth, from and to. */
  push?: [Place, Place];
  /** When anybody works there, h. */
  hours: [number, number];
  /** The year it opened. */
  from?: number;
};
/** What stands in a yard of road machines, or of the power company (life/depot/). */
export const DEPOT_CRAFTS = ['dumptruck', 'grader', 'excavator', 'bulldozer', 'roller', 'linetruck'] as const; // prettier-ignore
export type DepotCraft = (typeof DEPOT_CRAFTS)[number];
export const DEPOT_THINGS = ['gravel', 'sand', 'blocks', 'bars', 'hut', 'floodlight', 'reels', 'poles', 'transformers'] as const; // prettier-ignore
/** A place, and which way it faces, radians from east round through south. */
export type Facing = [lng: number, lat: number, way: number];
/**
 * Where a city's road machines stand. Its dump trucks and graders leave from here for work on the
 * streets and come back: from the street into a lane, along that, and backward into their bay. One of
 * the power company has the trucks that mend its lines.
 */
export type Depot = {
  id: string;
  serves?: 'power';
  /** All of its ground, not closed. */
  yard: Place[];
  /** Of that, what is driven bare, and where more things lie on bare ground. */
  bare: Place[];
  store?: Place[];
  /** Where they turn off the street, and where they are back on it, each on the side they drive on and facing the way they go. */
  in: Facing;
  out: Facing;
  /** They stand in a row beside this line, so far apart as they are many, and face it: from the end that they come from. */
  row: { from: Place; to: Place; crafts: (DepotCraft | null)[]; way: number };
  /** How far before the row the lane is, m. */
  lane: number;
  /** Where one is loaded, on the lane, and the excavator or the crane that does it, with what it takes that from: `heap` is one of `things`. */
  loads: Facing;
  digger: Facing;
  heap: number;
  /** What never leaves. */
  stands: { craft: DepotCraft; at: Facing }[];
  things: { kind: (typeof DEPOT_THINGS)[number]; at: Facing; long: number; wide: number }[];
  /** When anybody works there, h; after a storm they go at any hour. */
  hours: [number, number];
};
/** A field so large that tractors work it, along lines that lie `way`, radians from east round through south. */
export type TilledField = {
  ring: Place[];
  way: number;
  /** Whether they are at it; if not it lies as they have left it. */
  worked?: true;
  /** What it looks like then: plowed, harrowed, or planted. */
  lies: TilledStage;
};
/** What a tractor makes of a field, one after the other. */
export const TILLED = ['plowed', 'harrowed', 'planted'] as const;
export type TilledStage = (typeof TILLED)[number];
/** A piece of a road that isn't open yet: it is drawn as any other, but nobody drives on it. */
export type ClosedRoad = {
  id: string;
  name?: string;
  line: Place[];
  /** m. */
  wide: number;
  /** What it is so far: slabs, or the earth that they will be laid on. */
  made: 'concrete' | 'earth';
  /** The first year a satellite saw it. */
  from?: number;
  /** Which of its ends have a barrier across: its first point, its last. */
  shut?: ('start' | 'end')[];
};
/** A yard of a power grid: steel frames that carry its wires, and what stands under them. */
export type PowerStation = {
  id: string;
  name: string;
  /** All of its ground, fenced; and of that what is gravel. Not closed. */
  yard: Place[];
  gravel: Place[][];
  /** Where the fence is open: the middle of each gate. */
  gates: Place[];
  /** The beams of its frames, with a post at each point; and the wires from one to the next. */
  frames: Place[][];
  buses: Place[][];
  /** Where its filters stand in rows. */
  banks: Place[][];
  /** Its transformers, and which way their length lies, radians from east round through south. */
  units: [lng: number, lat: number, way: number][];
  /** How high the beams are, m. */
  high: number;
};
/** A line of pylons, from one to the next; one of its points may be a frame of a station. */
export type PowerLine = {
  id: string;
  name: string;
  /** Thousands of volts. */
  kv: number;
  towers: Place[];
  /** How high they are, m, and how many wires hang on them. */
  high: number;
  wires: number;
  /** Whether each of its ends is a frame of a station and no pylon: its first point, its last. */
  tied?: ('start' | 'end')[];
};
/** All but the courses and ponds are missing from a file older than they are. */
export type Grounds = {
  courses: GolfCourse[];
  ponds: Pond[];
  landfills?: Landfill[];
  depots?: Depot[];
  tilled?: TilledField[];
  roads?: ClosedRoad[];
  stations?: PowerStation[];
  lines?: PowerLine[];
};

/** How wide the banks of earth between the ponds are, m, from the water out. */
export const DIKE = 2.2;

const numbers = (value: unknown, length: number): boolean =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite);
const places = (value: unknown, least: number): boolean =>
  Array.isArray(value) && value.length >= least && value.every((place) => numbers(place, 2));

function isCourse(value: unknown): value is GolfCourse {
  if (!value || typeof value !== 'object') return false;
  const { id, outline, wide, holes, bunkers, range, roofs, trees } = value as Partial<GolfCourse>;
  return (
    typeof id === 'string' &&
    places(outline, 3) &&
    Number.isFinite(wide) &&
    Array.isArray(holes) &&
    holes.length > 0 &&
    holes.every(
      ({ par, line, green }) => Number.isInteger(par) && places(line, 2) && numbers(green, 5),
    ) && // prettier-ignore
    Array.isArray(bunkers) &&
    bunkers.every((one) => numbers(one, 5)) &&
    (range === undefined || (places(range.ring, 3) && places(range.mats, 2))) &&
    Array.isArray(roofs) &&
    roofs.every(({ ring, high }) => places(ring, 3) && Number.isFinite(high)) &&
    Array.isArray(trees) &&
    trees.every((one) => numbers(one, 4))
  );
}

function isLandfill(value: unknown): value is Landfill {
  if (!value || typeof value !== 'object') return false;
  const { id, yard, heap, pit, way, face, deep, push, hours, from } = value as Partial<Landfill>;
  return (
    typeof id === 'string' &&
    places(yard, 3) &&
    places(heap, 3) &&
    (pit === undefined || places(pit, 3)) &&
    places(way, 2) &&
    places(face, 2) &&
    Number.isFinite(deep) &&
    (push === undefined || places(push, 2)) &&
    numbers(hours, 2) &&
    (from === undefined || Number.isInteger(from))
  );
}
function isDepot(value: unknown): value is Depot {
  if (!value || typeof value !== 'object') return false;
  const { id, serves, yard, bare, store, row, lane, loads, digger, heap, stands, things, hours, ...gate } = value as Partial<Depot>; // prettier-ignore
  return (
    typeof id === 'string' &&
    (serves === undefined || serves === 'power') &&
    places(yard, 3) &&
    places(bare, 3) &&
    (store === undefined || places(store, 3)) &&
    [gate.in, gate.out, loads, digger].every((at) => numbers(at, 3)) &&
    !!row &&
    places([row.from, row.to], 2) &&
    Number.isFinite(row.way) &&
    Array.isArray(row.crafts) &&
    row.crafts.length > 1 &&
    row.crafts.every((craft) => craft === null || DEPOT_CRAFTS.includes(craft)) &&
    DEPOT_CRAFTS.includes(row.crafts.at(-1)!) &&
    Number.isFinite(lane) &&
    Array.isArray(stands) &&
    stands.every(({ craft, at }) => DEPOT_CRAFTS.includes(craft) && numbers(at, 3)) &&
    Array.isArray(things) &&
    things.every(
      ({ kind, at, long, wide }) => DEPOT_THINGS.includes(kind) && numbers([...at, long, wide], 5),
    ) && // prettier-ignore
    !!things[heap!] &&
    numbers(hours, 2)
  );
}
const isTilled = (value: unknown): value is TilledField => {
  if (!value || typeof value !== 'object') return false;
  const { ring, way, lies } = value as Partial<TilledField>;
  return places(ring, 3) && Number.isFinite(way) && TILLED.includes(lies as TilledStage);
};

const every = (value: unknown, is: (one: unknown) => boolean): boolean =>
  Array.isArray(value) && value.every(is);
const ends = (value: unknown): boolean =>
  value === undefined || every(value, (one) => one === 'start' || one === 'end');
function isRoad(value: unknown): value is ClosedRoad {
  if (!value || typeof value !== 'object') return false;
  const { id, name, line, wide, made, from, shut } = value as Partial<ClosedRoad>;
  return (
    typeof id === 'string' &&
    (name === undefined || typeof name === 'string') &&
    places(line, 2) &&
    Number.isFinite(wide) &&
    (made === 'concrete' || made === 'earth') &&
    (from === undefined || Number.isInteger(from)) &&
    ends(shut)
  );
}
function isStation(value: unknown): value is PowerStation {
  if (!value || typeof value !== 'object') return false;
  const { id, name, yard, gravel, gates, frames, buses, banks, units, high } =
    value as Partial<PowerStation>;
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    places(yard, 3) &&
    every(gravel, (one) => places(one, 3)) &&
    places(gates, 0) &&
    [frames, buses].every((all) => every(all, (one) => places(one, 2))) &&
    every(banks, (one) => places(one, 3)) &&
    every(units, (one) => numbers(one, 3)) &&
    Number.isFinite(high)
  );
}
function isPowerLine(value: unknown): value is PowerLine {
  if (!value || typeof value !== 'object') return false;
  const { id, name, kv, towers, high, wires, tied } = value as Partial<PowerLine>;
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    [kv, high, wires].every(Number.isFinite) &&
    places(towers, 2) &&
    ends(tied)
  );
}

export const isGrounds = (value: unknown): value is Grounds => {
  if (!value || typeof value !== 'object') return false;
  const { courses, ponds, landfills = [], depots = [], tilled = [], roads = [], stations = [], lines = [] } = value as Partial<Grounds>; // prettier-ignore
  return (
    Array.isArray(courses) &&
    courses.every(isCourse) &&
    Array.isArray(ponds) &&
    ponds.every(
      ({ ring, from }) => places(ring, 3) && (from === undefined || Number.isInteger(from)),
    ) &&
    Array.isArray(landfills) &&
    landfills.every(isLandfill) &&
    Array.isArray(depots) &&
    depots.every(isDepot) &&
    Array.isArray(tilled) &&
    tilled.every(isTilled) &&
    every(roads, isRoad) &&
    every(stations, isStation) &&
    every(lines, isPowerLine)
  );
};
