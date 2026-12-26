/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, fields that tractors work, a road that
 * isn't open yet, a power station with its lines, a garden with a hedge maze, and a forest that has
 * only just been planted. Traced from satellite pictures in the city's pack (`grounds/`) and put
 * together by the pipeline, trees and bunkers too. Zod-free: the tile worker checks it with
 * `isGrounds`.
 */
import { localMetricProjection } from './flat-geometry';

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
  tilled?: TilledField[];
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
  const { courses, ponds, landfills = [], tilled = [], roads = [], stations = [], lines = [], gardens = [], forests = [] } = value as Partial<Grounds>; // prettier-ignore
  return (
    Array.isArray(courses) &&
    courses.every(isCourse) &&
    Array.isArray(ponds) &&
    ponds.every(
      ({ ring, from }) => places(ring, 3) && (from === undefined || Number.isInteger(from)),
    ) &&
    Array.isArray(landfills) &&
    landfills.every(isLandfill) &&
    Array.isArray(tilled) &&
    tilled.every(isTilled) &&
    every(roads, isRoad) &&
    every(stations, isStation) &&
    every(lines, isPowerLine) &&
    every(gardens, isGarden) &&
    every(forests, isForest)
  );
};
