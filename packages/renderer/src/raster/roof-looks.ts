/**
 * What a building's roof looks like where the map doesn't say: its paint and its shape, by what kind
 * of quarter it stands in (packages/shared/src/quarters.ts), how large it is and what it is for. It
 * goes by the building's own id, so it is the same in every tile and visit, and at nearly every zoom:
 * a few on the border of two blocks change with how exactly a zoom has their outline. An impression,
 * not survey data: where the colors of the city's roofs are known, those come first (roof-paints.ts).
 */
import {
  foldRoofAngle,
  RoofShape,
  type Quarter,
  type RoofNode,
  type RoofPlan,
} from '@atlas/shared';
import { GUESSED_PAINTS, PAINT_MASK, RoofMake } from '../classes';
import { Paint as P, roofPaint, type RoofPlace } from './roof-paints';
import { roofBounds, type RoofVertex } from './roofs';
import { signedArea } from './tile-space';

/** The paints of each quarter's houses where nobody has measured any: the oftener named, the more of them. */
const PAINTS: Partial<Record<Quarter, readonly number[]>> = {
  center: [P.concrete, P.concrete, P.iron, P.concrete, P.iron, P.white, P.concrete, P.iron, P.tan, P.red], // prettier-ignore
  waterside: [P.rust, P.orange, P.iron, P.clay, P.rust, P.tan, P.iron, P.orange, P.red],
  country: [P.straw, P.iron, P.clay, P.orange, P.tan, P.iron, P.straw, P.rust, P.white, P.blue],
};
/** What an estate's houses were built with, and a second one of them; some have been painted since. */
const ESTATE_PAINTS = [
  [P.rust, P.red],
  [P.teal, P.iron],
  [P.red, P.clay],
  [P.blue, P.iron],
  [P.clay, P.tan],
  [P.orange, P.red],
] as const;
/** What a room is roofed with that was built on later. */
const ADDED = [P.iron, P.rust, P.iron, P.orange, P.tan, P.concrete] as const;
const HALLS = [P.iron, P.iron, P.blue, P.iron, P.teal, P.white, P.rust] as const;
const WINGS = [P.teal, P.red, P.blue, P.white, P.clay, P.iron] as const;
const CANOPIES = [P.red, P.blue, P.orange, P.teal] as const;

/** How many of a quarter's roofs are patched with whatever sheets there were. */
const PATCHED: Readonly<Record<Quarter, number>> = {
  center: 0.04,
  estate: 0.03,
  town: 0.14,
  country: 0.24,
  waterside: 0.6,
};
/** How many of each shape, up to 1: gables, hips, and roofs that all slope one way. The rest are gables too. */
type Shapes = { hip: number; shed: number; /** Of the first two, how many have a room built on. */ added: number }; // prettier-ignore
const SHAPES: Readonly<Record<Quarter, Shapes>> = {
  center: { hip: 0.35, shed: 0.15, added: 0.25 },
  estate: { hip: 0, shed: 0, added: 0.18 },
  town: { hip: 0.35, shed: 0.08, added: 0.4 },
  country: { hip: 0.25, shed: 0.12, added: 0.4 },
  waterside: { hip: 0.08, shed: 0.3, added: 0.6 },
};

/** From how large a roof is a hall's, m²: the kinds that say so, and any other. */
const HALL_KINDS: ReadonlySet<unknown> = new Set(['building=industrial', 'building=warehouse']);
const HALL = { said: 120, any: 560 } as const;
export const FUEL = 'amenity=fuel';
/** How far the ground of a gas station goes beyond its canopy, m. */
export const FORECOURT = 5;
/**
 * A school's wing is so many times as long as it is wide, no wider than two rows of rooms (half of
 * it, m), no shorter than a room or two (half of it), and has a covered walk
 * along one side, so wide.
 */
const WING = { long: 1.7, wide: 9, least: 7, walk: 2.4 } as const;

export type RoofLeaf = Extract<RoofNode, { type: 'roof' }>;
export type RoofLook = {
  /** Its paint and what it is made of (`RoofMake`), as the byte over its id. */
  paint?: number;
  /** All of it, or its parts and how each of them is roofed. */
  shape: number;
  plan?: RoofPlan;
  parts?: ReadonlyMap<RoofLeaf, { shape: number; paint?: number }>;
};

export type RoofedBuilding = {
  /** Its id's hash. */
  seed: number;
  className: string;
  kind: unknown;
  /** Whether plain houses' paints are its own to have (classes.ts `PAINTED_CLASSES`). */
  painted: boolean;
  /** Whether it is a hall whatever its size: somebody has traced its gables (DATA.md "Traced roofs"). */
  traced?: boolean;
  /** Its outer ring, tile units. */
  ring: readonly RoofVertex[];
  /** Whether it may get parts: that is all there is of it, and no map says how it is roofed. */
  whole: boolean;
  /**
   * Whether some tile has only a part of it (geometry.ts `cutBySome`). It then goes by nothing that
   * takes all of its outline to tell, or it would look different on both sides of a tile's border.
   */
  cut: boolean;
  unitMeters: number;
  quarter: Quarter;
  estate: number;
  /** Where on the globe its middle is, for the size of its parts. */
  origin: (at: RoofVertex) => [number, number];
  /**
   * The colors of the city's roofs, where they have been measured. They come before the paints made
   * up here, but for a school's covered walk and the painted edge of a gas station's canopy.
   */
  place?: RoofPlace | undefined;
  /** The school whose grounds it stands on, and the middle of these. */
  campus?: { seed: number; yard: RoofVertex } | undefined;
};

/** The box round a footprint along its longest wall, and how much of that it fills. */
function boxOf(ring: readonly RoofVertex[], unitMeters: number) {
  let longest = 0,
    angle = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length > longest) [longest, angle] = [length, Math.atan2(q.y - p.y, q.x - p.x)];
  });
  angle = foldRoofAngle(angle);
  let box = roofBounds(ring, angle);
  if (box.halfWidth > box.halfLength) {
    angle = foldRoofAngle(angle + Math.PI / 2);
    box = roofBounds(ring, angle);
  }
  const area = Math.abs(signedArea(ring)) / 2;
  return {
    angle,
    center: box.center,
    length: box.halfLength * unitMeters,
    width: box.halfWidth * unitMeters,
    area: area * unitMeters ** 2,
    fills: area / Math.max(1e-6, 4 * box.halfLength * box.halfWidth),
  };
}

/** Independent dice of a building, 0–1 each. */
const diceOf = (seed: number) => (which: number) => {
  let h = Math.imul(seed ^ Math.imul(which + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
};
const pick = <T>(from: readonly T[], dice: number): T => from[Math.floor(dice * from.length)]!;

export function roofLook(of: RoofedBuilding): RoofLook {
  const {
    seed,
    className,
    kind,
    painted,
    traced = false,
    ring,
    whole,
    cut,
    unitMeters,
    quarter,
    estate,
    campus,
    place: known,
  } = of;
  const version = 1 as const;
  const dice = diceOf(seed);
  const box = boxOf(ring, unitMeters);
  const { length, width, area } = box;
  const school = cut
    ? kind === 'building=school'
    : (campus || kind === 'building=school' || className === 'building_school') &&
      length > WING.long * width &&
      width > WING.walk &&
      width < WING.wide &&
      length > WING.least;
  const boxed = box.fills > 0.9;
  if (kind === FUEL)
    return { shape: RoofShape.flat, paint: pick(CANOPIES, dice(0)) | RoofMake.canopy };

  // Traced in the pack because it is newer than any map: nobody has patched it or built on yet.
  const fresh = known?.told !== undefined && !known.worn;
  const hall =
    traced || (cut ? HALL_KINDS.has(kind) : area >= (HALL_KINDS.has(kind) ? HALL.said : HALL.any));
  // A church, a hall and a school have their ridge from end to end.
  const plain = hall || school || className === 'building_religious';
  let paint: number | undefined;
  if (school) {
    // All of a school's wings were roofed at one go.
    if (painted) paint = pick(WINGS, diceOf(campus?.seed ?? seed)(0));
    paint = (paint ?? 0) | RoofMake.hall | RoofMake.rooms;
  } else if (painted) {
    const any = 1 + Math.floor(dice(0) * GUESSED_PAINTS);
    if (hall) paint = pick(HALLS, dice(1)) | RoofMake.hall;
    else {
      const [first, second] = ESTATE_PAINTS[estate % ESTATE_PAINTS.length]!;
      paint =
        quarter === 'estate'
          ? dice(1) < 0.68
            ? first
            : dice(1) < 0.86
              ? second
              : any
          : pick(PAINTS[quarter] ?? [any], dice(1));
      if (!fresh && dice(2) < PATCHED[quarter]) paint |= RoofMake.patched;
    }
  }
  if (known) {
    // All of a school's wings that are too small to have been measured are alike.
    const own = school ? diceOf(campus?.seed ?? seed) : dice;
    paint = ((paint ?? 0) & ~PAINT_MASK) | roofPaint(known, own(1), plain ? 1 : own(11));
  }
  const look = (shape: number): RoofLook => ({ shape, ...(paint !== undefined && { paint }) });

  const shapes = SHAPES[quarter];
  const kinds = dice(3);
  const hipped = !plain && (quarter === 'estate' ? estate % 2 === 1 : kinds < shapes.hip);
  const shape = hipped ? RoofShape.hipped : RoofShape.gabled;
  if (!whole || cut || !boxed) return look(shape);
  const origin = of.origin(box.center);

  const angleDeg = (box.angle * 180) / Math.PI;
  const [ux, uy] = [Math.cos(box.angle), Math.sin(box.angle)];
  /** A part of the box, m along and across it from its middle. */
  const place = (along: number, across: number): [number, number] => [
    along * ux - across * uy,
    along * uy + across * ux,
  ];
  const part = (
    along: number,
    across: number,
    halfLengthM: number,
    halfWidthM: number,
    turned = false,
  ): RoofLeaf => ({
    type: 'roof',
    center: place(along, across),
    angleDeg: turned ? (angleDeg + 90) % 180 : angleDeg,
    halfLengthM,
    halfWidthM,
  });
  const split = (
    lean: RoofLeaf,
    rest: RoofLeaf,
    at: [number, number],
    turned: boolean,
    side: number,
    own: { shape: number; paint?: number },
  ): RoofLook => {
    // `turned` has gone past half a turn: then the split's other side is the positive one.
    const turn = angleDeg + (turned ? 90 : 0);
    const flips = turn >= 180;
    const positive = side > 0 !== flips;
    return {
      ...look(shape),
      plan: {
        version,
        origin,
        nodes: [
          {
            type: 'split',
            at,
            angleDeg: turn % 180,
            negative: positive ? 1 : 2,
            positive: positive ? 2 : 1,
          },
          rest,
          lean,
        ],
      },
      parts: new Map([
        [rest, { shape }],
        [lean, own],
      ]),
    };
  };
  const shed = RoofShape.gabled;

  if (school) {
    // The covered walk runs along the side to the yard.
    const out = campus
      ? { x: campus.yard.x - box.center.x, y: campus.yard.y - box.center.y }
      : { x: -uy, y: ux };
    const side = out.y * ux - out.x * uy >= 0 ? 1 : -1;
    const from = width - WING.walk;
    return split(
      part(0, side * from, length, WING.walk),
      part(0, (-side * WING.walk) / 2, length, width - WING.walk / 2),
      place(0, side * from),
      false,
      side,
      { shape: shed, paint: P.iron },
    );
  }
  if (plain) return look(shape);
  const side = dice(4) < 0.5 ? -1 : 1;
  if (!hipped && kinds < shapes.hip + shapes.shed && width < 5) {
    // It all slopes one way: the ridge is one of its long walls.
    const leaf = part(0, side * width, length, 2 * width);
    return {
      ...look(shape),
      plan: { version, origin, nodes: [leaf] },
      parts: new Map([[leaf, { shape: shed }]]),
    };
  }
  if (fresh || dice(5) >= shapes.added || area < 24 || area > 420) return look(shape);
  // A room built on a house whose color was measured has that too, and else one of its block's.
  const sheet = !known ? pick(ADDED, dice(6)) : roofPaint(known, dice(6), dice(12));
  const added = painted
    ? sheet | (dice(7) < 2 * PATCHED[quarter] ? RoofMake.patched : 0)
    : undefined;
  const own = { shape: shed, ...(added !== undefined && { paint: added }) };
  const share = 0.24 + 0.16 * dice(8);
  if (length > 1.35 * width && dice(9) < 0.55) {
    const long = Math.max(1.8, 2 * length * share);
    const from = length - long;
    // At one end, a wing with a ridge of its own across the house's, or a lean-to against it.
    const wing = long > 3 && dice(10) < 0.45;
    const lean = wing
      ? part(side * (length - long / 2), 0, Math.max(width, long / 2), long / 2, true)
      : part(side * from, 0, Math.max(width, long), long, true);
    const [halfLength, halfWidth] = [length - long / 2, width];
    const rest =
      halfLength >= halfWidth
        ? part((-side * long) / 2, 0, halfLength, halfWidth)
        : part((-side * long) / 2, 0, halfWidth, halfLength, true);
    // Across the box the turned axis runs the other way round.
    return split(lean, rest, place(side * from, 0), true, -side, wing ? { ...own, shape } : own);
  }
  const wide = Math.max(1.6, 2 * width * share);
  const from = width - wide;
  return split(
    part(0, side * from, length, wide),
    part(0, (-side * wide) / 2, length, width - wide / 2),
    place(0, side * from),
    false,
    side,
    own,
  );
}

/** The ground of a gas station: its canopy's box and so much round it, tile units. */
export function forecourt(ring: readonly RoofVertex[], unitMeters: number): RoofVertex[] {
  const { angle, center, length, width } = boxOf(ring, unitMeters);
  const [u, v] = [Math.cos(angle), Math.sin(angle)];
  const [a, b] = [(length + FORECOURT) / unitMeters, (width + FORECOURT) / unitMeters];
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) => ({ x: center.x + x! * u - y! * v, y: center.y + x! * v + y! * u })); // prettier-ignore
}
