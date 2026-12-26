/**
 * Grounds that somebody laid out and no map has (`<city>.grounds.json`, DATA.md): a golf course with
 * its holes, ponds with banks of earth round them, a landfill, fields that tractors work, and hot
 * springs with their pools. Traced from satellite pictures in the city's pack (`grounds/`) and put
 * together by the pipeline, trees and bunkers too. Zod-free: the tile worker checks it with `isGrounds`.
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
/** `landfills`, `tilled` and `springs` are missing from a file older than they are. */
export type Grounds = {
  courses: GolfCourse[];
  ponds: Pond[];
  landfills?: Landfill[];
  tilled?: TilledField[];
  springs?: Springs[];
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

export const isGrounds = (value: unknown): value is Grounds => {
  if (!value || typeof value !== 'object') return false;
  const { courses, ponds, landfills = [], tilled = [], springs = [] } = value as Partial<Grounds>;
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
    Array.isArray(springs) &&
    springs.every(isSprings)
  );
};
