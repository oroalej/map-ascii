/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, fields that tractors work, and ground where
 * somebody builds. Traced from satellite pictures in the city's pack (`grounds/`) and put together by the pipeline, trees and bunkers too. Zod-free: the tile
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
/** Those of them that somebody works on in the city's traffic or beside it (the simulation). */
export type WorkedGrounds = { landfills: Landfill[]; sites: BuildingGround[] };
/** `landfills`, `tilled` and `sites` are missing from a file older than they are. */
export type Grounds = {
  courses: GolfCourse[];
  ponds: Pond[];
  landfills?: Landfill[];
  tilled?: TilledField[];
  sites?: ClearedGround[];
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

export const isGrounds = (value: unknown): value is Grounds => {
  if (!value || typeof value !== 'object') return false;
  const { courses, ponds, landfills = [], tilled = [], sites = [] } = value as Partial<Grounds>;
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
    Array.isArray(sites) &&
    sites.every(isClearedGround)
  );
};
