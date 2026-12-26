/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, a yard of road machines, fields
 * that tractors work, open country with a year of its own, a road that isn't open yet, a power
 * station with its lines, a garden with a hedge maze, and a forest that has only just been planted. Traced from satellite pictures in the city's pack (`grounds/`) and put
 * together by the pipeline, trees and bunkers too. Zod-free: the tile worker reads and checks it with
 * `groundsFrom`.
 */
import { localMetricProjection } from './flat-geometry';
import { unpack, type Packed } from './packed';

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
/** What stands in a yard of road machines (life/depot/). */
export const DEPOT_CRAFTS = ['dumptruck', 'grader', 'excavator', 'bulldozer', 'roller'] as const;
export type DepotCraft = (typeof DEPOT_CRAFTS)[number];
export const DEPOT_THINGS = ['gravel', 'sand', 'blocks', 'bars', 'hut', 'floodlight'] as const;
/** A place, and which way it faces, radians from east round through south. */
export type Facing = [lng: number, lat: number, way: number];
/**
 * Where a city's road machines stand. Its dump trucks and graders leave from here for work on the
 * streets and come back: from the street into a lane, along that, and backward into their bay.
 */
export type Depot = {
  id: string;
  /** All of its ground, not closed. */
  yard: Place[];
  /** Of that, what is driven bare. */
  bare: Place[];
  /** Where they turn off the street, and where they are back on it, each on the side they drive on and facing the way they go. */
  in: Facing;
  out: Facing;
  /** They stand in a row beside this line, so far apart as they are many, and face it: from the end that they come from. */
  row: { from: Place; to: Place; crafts: (DepotCraft | null)[]; way: number };
  /** How far before the row the lane is, m. */
  lane: number;
  /** Where one is loaded, on the lane, and the excavator that does it, with its heap: `heap` is one of `things`. */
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
/**
 * What a large field looks like: earth as a tractor leaves it (`TILLED`) or with its first rows, a
 * grown crop, dry stubble, tall bright grass or the same as it turns yellow, short grass that cattle
 * graze, pale bare ground, and corn as it grows and as it ripens. Only corn is named: where nobody knows
 * the plants, the map doesn't either.
 */
export const OPEN_LOOKS = ['plowed', 'harrowed', 'sprouts', 'crop', 'straw', 'lush', 'ripe', 'meadow', 'pale', 'corn', 'tassels'] as const; // prettier-ignore
export type OpenLook = (typeof OPEN_LOOKS)[number];
/** So many days a field takes at least from one look to the next: it changes from one end to the other (renderer, grounds/open/year.ts). */
export const LOOK_LASTS = 11;
/** As many corners a gully may have. */
export const MOST_BENDS = 8;
export type OpenField = {
  ring: Place[];
  /** Which way its rows run, radians from east round through south. */
  way: number;
  /** From which day of a common year, 1-365, it looks like what; the last of a year goes on into the next. */
  year: [day: number, look: OpenLook][];
  /** How many graze there, and how many egrets stand in it. */
  cattle?: number;
  egrets?: number;
  /** Coconut palms that stand in it. */
  palms?: Place[];
};
/** Large fields as satellites saw them through the year, gullies that rain runs down from their first point to the last, and dirt tracks; so many m wide. */
export type OpenCountry = {
  fields: OpenField[];
  gullies: { line: Place[]; wide: number }[];
  tracks: { line: Place[]; wide: number }[];
};
/** How wide the bed of a gully is between its trees, m, so that their crowns leave some of it to be seen. */
export const bedOf = (wide: number) => Math.min(7, 0.45 * wide);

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
/**
 * A garden that people visit, with a maze of hedges. How the maze goes comes from `id` alone
 * (packages/renderer/src/grounds/garden/maze.ts).
 */
export type Garden = {
  id: string;
  /** Its middle; which way its columns go on, radians from east round through south, with its way in at the end of the middle row; how many columns and rows it has, and from one to the next, m. */
  maze: { at: Place; way: number; cells: [columns: number, rows: number]; pitch: number };
  /** The first leads from the gate to the maze. */
  paths: Place[][];
  /** m. */
  wide: number;
  /** Beds of flowers. */
  beds: Oval[];
  /** The middle of its playground, and which way its swings stand. */
  play?: [lng: number, lat: number, way: number];
  /** When it is open, h. */
  hours: [number, number];
};
/** Places that a garden reaches as far as, however its maze is turned: for a box round all of it. */
export function reachOf(
  maze: { at: Place; cells: Garden['maze']['cells']; pitch: number },
  paths: readonly Place[][],
  play?: Place,
): Place[] {
  const far = Math.hypot(...maze.cells) * (maze.pitch / 2);
  const round = (at: Place, m: number) => {
    const { from } = localMetricProjection(at);
    return [from([-m, -m]), from([m, m])].map(([lng, lat]): Place => [lng, lat]);
  };
  // A playground is some 17 m wide (grounds/garden/layout.ts).
  return [...paths.flat(), ...round(maze.at, far), ...(play ? round(play, 10) : [])];
}
/** Trees planted in rows where today's map already has a wood. */
export type YoungForest = {
  id: string;
  name: string;
  /** The wood on the map that this is instead of. */
  of: string;
  ring: Place[];
  /** Which way its rows run, radians from east round through south; from one row to the next, and from tree to tree, m. */
  way: number;
  apart: [rows: number, trees: number];
  /** Until this year it was a dump, bare and full of garbage. */
  dump: number;
  /** By such a year so much of it was planted, 0-1, row by row from the side that its rows' right hand is on. */
  planted: [year: number, share: number][];
  /** The year of the newest picture of it, which is how large its trees are on today's map. */
  seen: number;
  /** Where those who look after it come in. */
  gate: Place;
};
/** All but the courses and ponds are missing from a file older than they are. */
export type Grounds = {
  courses: GolfCourse[];
  ponds: Pond[];
  landfills?: Landfill[];
  depots?: Depot[];
  tilled?: TilledField[];
  open?: OpenCountry;
  roads?: ClosedRoad[];
  stations?: PowerStation[];
  lines?: PowerLine[];
  gardens?: Garden[];
  forests?: YoungForest[];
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
  const { id, yard, bare, row, lane, loads, digger, heap, stands, things, hours, ...gate } = value as Partial<Depot>; // prettier-ignore
  return (
    typeof id === 'string' &&
    places(yard, 3) &&
    places(bare, 3) &&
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

const isOpen = (value: unknown): value is OpenCountry => {
  if (!value || typeof value !== 'object') return false;
  const { fields, gullies, tracks } = value as Partial<OpenCountry>;
  const count = (of: unknown) => of === undefined || Number.isInteger(of);
  return (
    Array.isArray(fields) &&
    fields.every(
      ({ ring, way, year, cattle, egrets, palms = [] }) =>
        places(ring, 3) &&
        places(palms, 0) &&
        Number.isFinite(way) &&
        Array.isArray(year) &&
        year.length > 0 &&
        year.every(([day, look]) => Number.isInteger(day) && OPEN_LOOKS.includes(look)) &&
        count(cattle) &&
        count(egrets),
    ) &&
    [gullies, tracks].every(
      (all) =>
        Array.isArray(all) &&
        all.every(({ line, wide }) => places(line, 2) && Number.isFinite(wide)),
    )
  );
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

function isGarden(value: unknown): value is Garden {
  if (!value || typeof value !== 'object') return false;
  const { id, maze, paths, wide, beds, play, hours } = value as Partial<Garden>;
  return (
    typeof id === 'string' &&
    !!maze &&
    numbers(maze.at, 2) &&
    Number.isFinite(maze.way) &&
    Number.isFinite(maze.pitch) &&
    numbers(maze.cells, 2) &&
    maze.cells.every((many) => Number.isInteger(many) && many > 2) &&
    every(paths, (one) => places(one, 2)) &&
    !!paths?.length &&
    Number.isFinite(wide) &&
    every(beds, (one) => numbers(one, 5)) &&
    (play === undefined || numbers(play, 3)) &&
    numbers(hours, 2)
  );
}
function isForest(value: unknown): value is YoungForest {
  if (!value || typeof value !== 'object') return false;
  const { id, name, of, ring, way, apart, dump, planted, seen, gate } =
    value as Partial<YoungForest>;
  return (
    [id, name, of].every((one) => typeof one === 'string') &&
    places(ring, 3) &&
    Number.isFinite(way) &&
    numbers(apart, 2) &&
    apart!.every((far) => far >= 1) &&
    [dump, seen].every(Number.isInteger) &&
    every(planted, (one) => numbers(one, 2)) &&
    numbers(gate, 2)
  );
}

export const isGrounds = (value: unknown): value is Grounds => {
  if (!value || typeof value !== 'object') return false;
  const { courses, ponds, landfills = [], depots = [], tilled = [], open, roads = [], stations = [], lines = [], gardens = [], forests = [] } = value as Partial<Grounds>; // prettier-ignore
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
    (open === undefined || isOpen(open)) &&
    every(roads, isRoad) &&
    every(stations, isStation) &&
    every(lines, isPowerLine) &&
    every(gardens, isGarden) &&
    every(forests, isForest)
  );
};

/** What a file of them says, packed (packed.ts) or as they are, or nothing where it isn't whole. */
export function groundsFrom(file: unknown): Grounds | undefined {
  try {
    const packed = !!file && typeof file === 'object' && 'lists' in file;
    const grounds = packed ? unpack(file as Packed) : file;
    return isGrounds(grounds) ? grounds : undefined;
  } catch {
    return undefined;
  }
}
