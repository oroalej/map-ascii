/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, a yard of road machines, yards where trucks are unloaded, fields
 * that tractors work, open country with a year of its own, ground where
 * somebody builds, a road that isn't open yet, a power station with its lines, hot springs with their pools, a garden with a hedge maze, and a forest that has only just been planted. Traced from satellite pictures in the city's pack (`grounds/`) and put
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
/**
 * Where trucks are unloaded behind a store or before a warehouse: from the street into a lane, along
 * that, and backward into a bay, where forklifts take what they bring in under the roof. Who that is
 * for is not known, so nothing says it. Before a factory they are loaded with what it makes instead.
 */
export type LoadingYard = {
  id: string;
  /** What of it is driven bare, or has concrete, not closed. */
  bare?: Place[];
  paved?: Place[];
  /** Where they turn off the street, and where they are back on it, as those of a depot. */
  in: Facing;
  out: Facing;
  /** They stand along this line, so many side by side, and face away from the wall behind them. */
  row: { from: Place; to: Place; bays: number; way: number };
  /** How far before the row the lane is, and behind it the wall, m. */
  lane: number;
  wall: number;
  craft: (typeof YARD_CRAFTS)[number];
  /** Whether they come empty, and forklifts bring out what they leave with. */
  loads?: true;
  /** All of them are of this color; each of its own otherwise. */
  paint?: YardPaint;
  forklifts: number;
  /** When anybody works there, h. */
  hours: [number, number];
};
export const YARD_CRAFTS = ['container', 'truck'] as const;
export const YARD_PAINTS = ['white', 'red', 'blue', 'green', 'yellow', 'orange'] as const;
export type YardPaint = (typeof YARD_PAINTS)[number];
/**
 * What stands in the open or on the roofs where something is made or raised, such as at a factory or
 * along a farm's barns. Who that is, and what of it is really there, only the pack's sources say.
 */
export type Works = {
  id: string;
  /** What of it is driven or walked bare, and whether pale gravel lies there instead of earth. */
  bare?: Place[];
  gravel?: true;
  things: WorksThing[];
  /** The way that somebody who works there goes, over and over, and what is parked there meanwhile. */
  round?: Place[];
  parked: { craft: (typeof WORKS_CRAFTS)[number]; at: Facing; paint?: YardPaint }[];
  haul?: WorksHaul;
  /** When anybody works there, and its vents steam, h. */
  hours: [number, number];
};
/**
 * An excavator digs where a `heap` begins and loads a dump truck at the end of its way `home`. That
 * drives `there`, stops, backs straight to where its way home starts, tips what it has, and comes back.
 */
export type WorksHaul = { digger: Facing; heap: Place; there: Place[]; home: Place[] };
export const WORKS_CRAFTS = ['container', 'truck', 'dumptruck'] as const;
export type WorksThing = {
  kind: (typeof WORKS_THINGS)[number];
  /** Its middle, and which way its longer side lies. */
  at: Facing;
  long: number;
  wide: number;
  high: number;
  /** How high the roof is that it stands on, m; 0 on the ground. */
  on: number;
  /** A row of so `many`, evenly from there `to` here; or where a belt goes, whose near end is `on` and whose far end `high`. */
  to?: Place;
  many?: number;
  /** 0xRRGGBB, if it has a color that is known. */
  paint?: number;
};
/**
 * A fan that turns, a vent that steams, a silo, crates in stacks, a lamp on a post that burns by night,
 * a heap of gravel or sand, a bin or a machine in its case, and a belt that climbs from its near end up
 * to so high at its far end, with what the heap there is of.
 */
export const WORKS_THINGS = [
  'fan',
  'vent',
  'silo',
  'crates',
  'lamp',
  'heap',
  'bin',
  'belt',
] as const;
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
/** A pool people bathe in: how warm it is, °C, how deep, m, and where on its rim the steps go in. */
export type SpringPool = { ring: Place[]; heat: number; deep: number; steps: Place };
/** Hot springs that people bathe in. No ring of theirs is closed. */
export type Springs = {
  id: string;
  /** The grass of the clearing, and the paved ground round the pools. */
  lawn: Place[];
  decks: Place[][];
  pools: SpringPool[];
  /**
   * The ways people go: on the deck and off it, meeting at corners that they share. The first begins
   * at the gate, and one leads to the steps of each pool.
   */
  paths: Place[][];
  /** Where planks lead over water, from bank to bank. */
  bridges: [Place, Place][];
  lamps: Place[];
  trees: [lng: number, lat: number, high: number, crown: number][];
  /** When they are open, h. */
  hours: [number, number];
  /** The year they opened. */
  from?: number;
};
/** A building that goes up there. What the pack does not know of it is made up. */
export type GroundBuilding = {
  /** Its middle, and along its front, radians from east round through south: the yard is on its left. */
  at: Place;
  way: number;
  /** Along its front and away from it, m, and its storeys. */
  long: number;
  deep: number;
  storeys: number;
  /** The day it was begun, in days since 1970, and how many it takes. */
  began: number;
  days: number;
};
/** Ground that was cleared to build on, and where nobody may be at work. */
export type ClearedGround = {
  id: string;
  /** All of its ground that was laid bare, not closed. */
  ring: Place[];
  /** The year it was cleared. */
  from?: number;
  /** Since what year grass is back on it but for these patches, and where the ground is dug out and wet; none closed. */
  regrown?: { from: number; bare: Place[][]; hollows: Place[][] };
};
/**
 * Such ground with work on it: machines dig, trucks haul what they dig to where it is wanted, and
 * buildings rise floor by floor.
 */
export type BuildingGround = ClearedGround & {
  /** From where trucks are loaded to where they tip, and which way a bulldozer pushes that on. */
  haul: Place[];
  push: Place;
  /** How many trucks go to and fro. */
  trucks: number;
  /** Other excavators: where each stands, and what way it digs. */
  digs: [Place, Place][];
  buildings: GroundBuilding[];
  /** When anybody works there, h. */
  hours: [number, number];
};
export const isWorked = (site: ClearedGround): site is BuildingGround => 'haul' in site;

/**
 * What a large field looks like: earth as a tractor leaves it (`TILLED`) or with its first rows, a
 * grown crop, dry stubble, tall bright grass or the same as it turns yellow, short grass that cattle
 * graze, pale bare ground, corn as it grows and as it ripens, a crop of any other kind when it is ripe,
 * and grass in the dry months, brown with a green patch here and there. Only corn is named: where nobody
 * knows the plants, the map doesn't either. Machines cut what is golden, if straw comes after it.
 */
export const OPEN_LOOKS = ['plowed', 'harrowed', 'sprouts', 'crop', 'straw', 'lush', 'ripe', 'meadow', 'pale', 'corn', 'tassels', 'golden', 'dry'] as const; // prettier-ignore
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
  /** The streets of the map that it takes the place of, by their ids. */
  instead?: string[];
  /** Concrete that is poured from its last point back, on top of what it is: from which day on (since 1970), and how many meters a day. */
  paving?: { since: number; pace: number };
};
/**
 * A street of the map that is rebuilt while traffic goes on: wider, with a new sidewalk on one side
 * from its first point to its last, and then on the other side back.
 */
export type RebuiltStreet = {
  /** The street's own id in the map. */
  id: string;
  name: string;
  line: Place[];
  /** From curb to curb, m. */
  wide: number;
  /** The first day of the works and the last one (since 1970). */
  days: [from: number, to: number];
  /** Where other streets come in: how far along, on its left (-1) or right (1), and half as wide as each is, m. */
  mouths: [along: number, side: number, half: number][];
  /** How much room there is beyond the curb, m, in each stretch of so many m along: on its left, on its right. */
  every: number;
  room: [left: number[], right: number[]];
};
/** Small solar lights that are set into a road of the map, in rows along both of its edges and its middle. */
export type RoadStuds = {
  /** The road's pieces in the map that they lie on, by their ids. */
  ids: string[];
  line: Place[];
  /** From edge to edge, m, and how far it is from one to the next along it. */
  wide: number;
  every: number;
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
/** Ground where vehicles stand and drive, such as the yard of a terminal: no grass or tree is left on it. Not closed. */
export type PavedYard = { id: string; ring: Place[] };
/** All but the courses and ponds are missing from a file older than they are. */
export type Grounds = {
  courses: GolfCourse[];
  ponds: Pond[];
  landfills?: Landfill[];
  depots?: Depot[];
  docks?: LoadingYard[];
  works?: Works[];
  tilled?: TilledField[];
  springs?: Springs[];
  open?: OpenCountry;
  roads?: ClosedRoad[];
  stations?: PowerStation[];
  lines?: PowerLine[];
  streets?: RebuiltStreet[];
  studs?: RoadStuds[];
  sites?: ClearedGround[];
  gardens?: Garden[];
  forests?: YoungForest[];
  yards?: PavedYard[];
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
function isLoadingYard(value: unknown): value is LoadingYard {
  if (!value || typeof value !== 'object') return false;
  const { id, bare, paved, row, lane, wall, craft, loads, paint, forklifts, hours, ...gate } = value as Partial<LoadingYard>; // prettier-ignore
  return (
    typeof id === 'string' &&
    [bare, paved].every((ring) => ring === undefined || places(ring, 3)) &&
    [gate.in, gate.out].every((at) => numbers(at, 3)) &&
    !!row &&
    places([row.from, row.to], 2) &&
    Number.isInteger(row.bays) &&
    row.bays > 1 &&
    [row.way, lane, wall, forklifts].every(Number.isFinite) &&
    YARD_CRAFTS.includes(craft!) &&
    (loads === undefined || loads === true) &&
    (paint === undefined || YARD_PAINTS.includes(paint)) &&
    numbers(hours, 2)
  );
}
const isWorksThing = (value: unknown) => {
  const { kind, at, long, wide, high, on, to, many, paint = 0 } = value as Partial<WorksThing>;
  return (
    WORKS_THINGS.includes(kind!) &&
    numbers(at, 3) &&
    [long, wide, high, on].every(Number.isFinite) &&
    (to ? numbers(to, 2) : kind !== 'belt') &&
    (to && kind !== 'belt' ? Number.isInteger(many) && many! > 1 : many === undefined) &&
    Number.isInteger(paint)
  );
};
function isWorks(value: unknown): value is Works {
  if (!value || typeof value !== 'object') return false;
  const { id, bare, gravel, round, things, parked, haul, hours } = value as Partial<Works>;
  return (
    typeof id === 'string' &&
    (bare === undefined || places(bare, 3)) &&
    (gravel === undefined || gravel === true) &&
    (round === undefined || places(round, 2)) &&
    every(things, isWorksThing) &&
    every(parked, (one) => {
      const { craft, at, paint } = one as Partial<Works['parked'][number]>;
      return WORKS_CRAFTS.includes(craft!) && numbers(at, 3) && (paint === undefined || YARD_PAINTS.includes(paint)); // prettier-ignore
    }) &&
    (haul === undefined ||
      (numbers(haul.digger, 3) &&
        numbers(haul.heap, 2) &&
        places(haul.there, 2) &&
        places(haul.home, 2))) && // prettier-ignore
    numbers(hours, 2)
  );
}
const isTilled = (value: unknown): value is TilledField => {
  if (!value || typeof value !== 'object') return false;
  const { ring, way, lies } = value as Partial<TilledField>;
  return places(ring, 3) && Number.isFinite(way) && TILLED.includes(lies as TilledStage);
};

function isSprings(value: unknown): value is Springs {
  if (!value || typeof value !== 'object') return false;
  const { id, lawn, decks, pools, paths, bridges, lamps, trees, hours, from } = value as Partial<Springs>; // prettier-ignore
  const all = <T>(list: readonly T[] | undefined, one: (value: T) => boolean) =>
    Array.isArray(list) && (list as readonly T[]).every(one);
  return (
    typeof id === 'string' &&
    places(lawn, 3) &&
    all(decks, (ring) => places(ring, 3)) &&
    all(
      pools,
      ({ ring, heat, deep, steps }) => places(ring, 3) && numbers([heat, deep], 2) && numbers(steps, 2), // prettier-ignore
    ) &&
    !!pools?.length &&
    all(paths, (line) => places(line, 2)) &&
    !!paths?.length &&
    all(bridges, (line) => places(line, 2)) &&
    places(lamps, 0) &&
    all(trees, (one) => numbers(one, 4)) &&
    numbers(hours, 2) &&
    (from === undefined || Number.isInteger(from))
  );
}
const isBuilding = (value: unknown): value is GroundBuilding => {
  if (!value || typeof value !== 'object') return false;
  const { at, way, long, deep, storeys, began, days } = value as Partial<GroundBuilding>;
  return numbers(at, 2) && numbers([way, long, deep, storeys, began, days], 6);
};
const isRegrown = (value: Partial<NonNullable<ClearedGround['regrown']>>) =>
  Number.isInteger(value.from) &&
  [value.bare, value.hollows].every(
    (rings) => Array.isArray(rings) && rings.every((ring) => places(ring, 3)),
  );
function isClearedGround(value: unknown): value is ClearedGround {
  if (!value || typeof value !== 'object') return false;
  const { id, ring, from, regrown } = value as Partial<ClearedGround>;
  return (
    typeof id === 'string' &&
    places(ring, 3) &&
    (from === undefined || Number.isInteger(from)) &&
    (regrown === undefined || isRegrown(regrown)) &&
    (!('haul' in value) || isWork(value as Partial<BuildingGround>))
  );
}
function isWork({ haul, push, trucks, digs, buildings, hours }: Partial<BuildingGround>) {
  return (
    places(haul, 2) &&
    numbers(push, 2) &&
    Number.isInteger(trucks) &&
    Array.isArray(digs) &&
    digs.every((one) => places(one, 2)) &&
    Array.isArray(buildings) &&
    buildings.every(isBuilding) &&
    numbers(hours, 2)
  );
}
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
  const { id, name, line, wide, made, from, shut, instead, paving } = value as Partial<ClosedRoad>;
  return (
    typeof id === 'string' &&
    (name === undefined || typeof name === 'string') &&
    places(line, 2) &&
    Number.isFinite(wide) &&
    (made === 'concrete' || made === 'earth') &&
    (from === undefined || Number.isInteger(from)) &&
    ends(shut) &&
    (instead === undefined || every(instead, (one) => typeof one === 'string')) &&
    (paving === undefined || (Number.isInteger(paving.since) && paving.pace > 0))
  );
}
function isRebuilt(value: unknown): value is RebuiltStreet {
  if (!value || typeof value !== 'object') return false;
  const { id, name, line, wide, days, mouths, every: each, room } = value as Partial<RebuiltStreet>;
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    places(line, 2) &&
    Number.isFinite(wide) &&
    numbers(days, 2) &&
    days![0] < days![1] &&
    every(mouths, (one) => numbers(one, 3) && Math.abs((one as number[])[1]!) === 1) &&
    Number.isFinite(each) &&
    Array.isArray(room) &&
    room.length === 2 &&
    room.every((side) => every(side, Number.isFinite))
  );
}
function isStuds(value: unknown): value is RoadStuds {
  if (!value || typeof value !== 'object') return false;
  const { ids, line, wide, every: apart } = value as Partial<RoadStuds>;
  return (
    every(ids, (id) => typeof id === 'string') &&
    places(line, 2) &&
    numbers([wide, apart], 2) &&
    apart! > 0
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

const isYard = (value: unknown): value is PavedYard => {
  const { id, ring } = (value ?? {}) as Partial<PavedYard>;
  return typeof id === 'string' && places(ring, 3);
};

export const isGrounds = (value: unknown): value is Grounds => {
  if (!value || typeof value !== 'object') return false;
  const { courses, ponds, landfills = [], depots = [], docks = [], works = [], tilled = [], open, sites = [], roads = [], stations = [], lines = [], springs = [], streets = [], studs = [], gardens = [], forests = [], yards = [] } = value as Partial<Grounds>; // prettier-ignore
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
    every(docks, isLoadingYard) &&
    every(works, isWorks) &&
    Array.isArray(tilled) &&
    tilled.every(isTilled) &&
    Array.isArray(springs) &&
    springs.every(isSprings) &&
    (open === undefined || isOpen(open)) &&
    every(sites, isClearedGround) &&
    every(roads, isRoad) &&
    every(stations, isStation) &&
    every(lines, isPowerLine) &&
    every(streets, isRebuilt) &&
    every(studs, isStuds) &&
    every(gardens, isGarden) &&
    every(forests, isForest) &&
    every(yards, isYard)
  );
};

/** Those of them that somebody works on in the city's traffic or beside it (the simulation). */
export type WorkedGrounds = Partial<Pick<Grounds, 'landfills' | 'depots' | 'docks'>> & { sites?: BuildingGround[] }; // prettier-ignore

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
