/**
 * A tile's streets as they meet each other, before anything is drawn or walked along them: the
 * joints the archive's simplification left out are put back, and every bend is given the curve
 * that vehicles take through it (life/curves.ts), so that a road runs where its traffic does.
 */
import {
  bendReaches,
  cornerReach,
  curveCorners,
  curvePose,
  fillet,
  type Curve,
} from '../life/curves';
import { TILE_QUANTIZATION_TOLERANCE, vertexKey } from '../life/geometry';
import { boundsOf } from '../life/occupancy';
import { EXTENT, insidePolygon, type TilePoint } from './tile-space';

/** How far past its edge a tile's lines run before the archive cuts them, units. */
export const BUFFER = 80;

export type Bend = {
  curve: Curve;
  /** How far the curve turns, radians, and how far its middle is from the corner, m. */
  turn: number;
  shift: number;
  /** The stretch of the curve this line runs, units along from its corner. */
  from: number;
  to: number;
};
/** A street's line, and the bend at each of its points, if there is one. */
export type RoadPath = {
  points: readonly TilePoint[];
  bends: readonly (Bend | undefined)[];
};

/** Where `p` falls on a segment: its share along, and how far off it is. */
export function onSegment(p: TilePoint, a: TilePoint, b: TilePoint) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return { t, off: Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) };
}

/** A line's points without repeats. */
export const distinct = (points: readonly TilePoint[]): TilePoint[] =>
  points
    .filter((p, i) => i === 0 || p.x !== points[i - 1]!.x || p.y !== points[i - 1]!.y)
    .map(({ x, y }) => ({ x, y }));

const cut = ({ x, y }: TilePoint) => Math.min(x, y) <= -BUFFER || Math.max(x, y) >= EXTENT + BUFFER;
/** The archive gives a line a point where it leaves the tile, whatever is there. */
export const border = ({ x, y }: TilePoint) => x === 0 || y === 0 || x === EXTENT || y === EXTENT;

/** What is where by the squares of the tile it is in, to look near a place without reading it all. */
const SQUARE = 256;
const ACROSS = Math.ceil((EXTENT + 2 * BUFFER) / SQUARE);
const square = (at: number) =>
  Math.max(0, Math.min(ACROSS - 1, Math.floor((at + BUFFER) / SQUARE)));
/** Every square within `reach` of a box. */
function eachSquare(
  [west, north, east, south]: ReturnType<typeof boundsOf>,
  reach: number,
  visit: (square: number) => void,
) {
  const right = square(east + reach),
    bottom = square(south + reach);
  for (let y = square(north - reach); y <= bottom; y++)
    for (let x = square(west - reach); x <= right; x++) visit(y * ACROSS + x);
}

/**
 * Simplified tiles lose the point where a street meets one that runs on nearly straight: put it
 * back, so that the two share it. Simplification moves a line by no more than rounding does, so a
 * street's end that close to another is on it, whatever the zoom; so is a bend right where it
 * crosses the other. Two streets that cross with no point of either there may be on two levels.
 */
export function restoreJoints<P extends readonly TilePoint[]>(
  lines: readonly P[],
): (P | TilePoint[])[] {
  const reach = TILE_QUANTIZATION_TOLERANCE;
  const has = new Map<number, number[]>();
  const squares: number[][] = [];
  /** Line, and which of its points the segment runs to. */
  const segments: [number, number][] = [];
  lines.forEach((line, l) =>
    line.forEach((p, i) => {
      const at = vertexKey(p.x, p.y);
      const owners = has.get(at);
      if (!owners) has.set(at, [l]);
      else if (!owners.includes(l)) owners.push(l);
      if (i === 0) return;
      const q = line[i - 1]!;
      const segment = segments.push([l, i]) - 1;
      eachSquare(boundsOf([q, p]), reach, (at) => (squares[at] ??= []).push(segment));
    }),
  );
  /** By line: where its joints go, and the point of its own that one stands in for. */
  const added = new Map<number, { at: number; t: number; p: TilePoint; for?: number }[]>();
  const done = new Set<number>();
  const join = (p: TilePoint, before?: TilePoint, after?: TilePoint) => {
    const own = has.get(vertexKey(p.x, p.y))!;
    const best = new Map<number, { at: number; t: number; off: number }>();
    for (const segment of squares[square(p.y) * ACROSS + square(p.x)] ?? []) {
      const [l, at] = segments[segment]!;
      if (own.includes(l)) continue;
      const a = lines[l]![at - 1]!,
        b = lines[l]![at]!;
      const { t, off } = onSegment(p, a, b);
      if (off > (best.get(l)?.off ?? reach)) continue;
      const side = (q: TilePoint) => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
      if (before && after && side(before) * side(after) >= 0) continue;
      best.set(l, { at, t, off });
    }
    for (const [l, { at, t }] of best) {
      // Right by a point of the street's own the two are one: the joint stands in for it.
      const near = [at - 1, at].find((i) => {
        const q = lines[l]![i]!;
        return Math.hypot(q.x - p.x, q.y - p.y) <= reach;
      });
      if (near !== undefined) {
        const q = lines[l]![near]!,
          key = vertexKey(q.x, q.y);
        if (has.get(key)!.length > 1 || done.has(key) || cut(q)) continue;
        done.add(key);
      }
      const joints = added.get(l) ?? [];
      if (!joints.length) added.set(l, joints);
      joints.push({ at, t, p, for: near });
    }
  };
  for (const line of lines)
    line.forEach((p, i) => {
      const end = i === 0 || i === line.length - 1;
      if (end && cut(p)) return;
      const at = vertexKey(p.x, p.y);
      if (done.has(at)) return;
      if (end) {
        done.add(at);
        join(p);
      } else if (!border(p)) join(p, line[i - 1], line[i + 1]);
    });
  return lines.map((line, l) => {
    const joints = added.get(l);
    if (!joints) return line;
    joints.sort((a, b) => a.at - b.at || a.t - b.t);
    const gone = new Set(joints.map((joint) => joint.for));
    const out: TilePoint[] = [];
    let next = 0;
    line.forEach((p, i) => {
      for (; joints[next]?.at === i; next++) {
        const { x, y } = joints[next]!.p;
        const last = out.at(-1);
        if (last?.x !== x || last.y !== y) out.push({ x, y });
      }
      if (!gone.has(i)) out.push(p);
    });
    return out;
  });
}

/** A line this close to a curve passes for it, m: gentler bends have none. */
export const CURVE_M = 0.2;
/**
 * How much of its reach a curve is given: the first of these that is `clear`, or else the last. A
 * vehicle goes through the same ones for its own (`clearCorner`, life/tile/corners.ts).
 */
const SHARES = [1, 0.75, 0.5, 0.35, 0.25];
/** The points of a rounded bend are no closer than this, m and tile units. */
const GAP_M = 0.5;
const GAP = 1;

/**
 * The curve at each bend of a tile's streets, and where one of them only goes on as another. A
 * corner that others meet at too keeps its place, for them to join it. `lines` repeat no points.
 * `clear` tells whether there is room for a curve in the lines that share it, by their indices.
 */
export function bendRoads(
  lines: readonly (readonly TilePoint[])[],
  unitMeters: number,
  clear: (curve: Curve, lines: readonly number[]) => boolean = () => true,
): RoadPath[] {
  const perMeter = 1 / unitMeters;
  const meets = new Map<number, [line: number, point: number][]>();
  lines.forEach((line, l) =>
    line.forEach((p, i) => {
      const key = vertexKey(p.x, p.y);
      const there = meets.get(key);
      if (there) there.push([l, i]);
      else meets.set(key, [[l, i]]);
    }),
  );
  const rooms = lines.map((line, l) => {
    const met = (p: TilePoint) => meets.get(vertexKey(p.x, p.y))!.some(([other]) => other !== l);
    return bendRooms(line, met, perMeter);
  });
  /** `into` and `on` are how much of the way there and of the way on it may take up, units. */
  const bend = (
    before: TilePoint,
    p: TilePoint,
    after: TilePoint,
    [into, on]: readonly [number, number],
    sharing: readonly number[],
  ) => {
    const ux = p.x - before.x,
      uy = p.y - before.y,
      wx = after.x - p.x,
      wy = after.y - p.y;
    const li = Math.hypot(ux, uy),
      lo = Math.hypot(wx, wy);
    if (!li || !lo) return;
    const turn = Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy));
    const whole = cornerReach(Math.tan(turn / 2), into, on, perMeter);
    let found: Omit<Bend, 'from' | 'to'> | undefined;
    for (const share of SHARES) {
      const reach = whole * share;
      // The middle of a curve is half its reach from the corner, by the sine of half the turn.
      const shift = (reach * unitMeters * Math.sin(turn / 2)) / 2;
      // In a coarse tile, its rounding hides more.
      if (shift <= Math.max(CURVE_M, unitMeters)) return;
      const curve = fillet(p.x, p.y, ux / li, uy / li, wx / lo, wy / lo, reach, perMeter);
      if (!curve) return;
      found = { curve, turn, shift };
      if (clear(curve, sharing)) break;
    }
    return found;
  };
  return lines.map((points, l) => ({
    points,
    bends: points.map((p, i): Bend | undefined => {
      const there = meets.get(vertexKey(p.x, p.y))!;
      if (there.length > 2 || border(p) || cut(p)) return;
      const before = points[i - 1],
        after = points[i + 1];
      const room = rooms[l]![i]!;
      if (before && after) {
        const own = there.length === 1 ? bend(before, p, after, [room, room], [l]) : undefined;
        return own && { ...own, from: -own.curve.before, to: own.curve.after };
      }
      const [other, at] = there.find(([m, j]) => m !== l || j !== i) ?? [l, i];
      const line = lines[other]!;
      if ((other === l && at === i) || (at > 0 && at < line.length - 1)) return;
      if (points.length < 2 || line.length < 2) return;
      // The two streets are one curve, half of it each.
      const beyond = line[at === 0 ? 1 : at - 1]!,
        left = rooms[other]![at]!;
      const half = before
        ? bend(before, p, beyond, [room, left], [l, other])
        : bend(beyond, p, after!, [left, room], [l, other]);
      return (
        half && {
          ...half,
          from: before ? -half.curve.before : 0,
          to: before ? 0 : half.curve.after,
        }
      );
    }),
  }));
}

/**
 * How far a line's bends may run at each of its points, units. Traffic takes a street in pieces, from
 * one that `meets` it to the next, and each piece shares its way out among its own.
 */
function bendRooms(line: readonly TilePoint[], meets: (p: TilePoint) => boolean, perMeter: number) {
  const out: number[] = [];
  let start = 0;
  for (let end = 1; end < line.length; end++) {
    if (end < line.length - 1 && !meets(line[end]!)) continue;
    const piece = line.slice(start, end + 1);
    // A street the archive cut short is as good as endless: its own tile sees all of it.
    if (cut(piece[0]!)) piece[0] = farOn(piece[1]!, piece[0]!);
    if (cut(piece.at(-1)!)) piece.push(farOn(piece.at(-2)!, piece.pop()!));
    const reaches = bendReaches(
      piece.flatMap(({ x, y }) => [x, y]),
      perMeter,
    );
    reaches.forEach((reach, i) => (out[start + i] = reach));
    start = end;
  }
  return out;
}
/** A point far on from `a` past `b`. */
const farOn = (a: TilePoint, b: TilePoint) =>
  point(b.x + (b.x - a.x) * 100, b.y + (b.y - a.y) * 100);

const point = (x: number, y: number): TilePoint => ({ x, y });
const turnsRight = (c: Curve) => (c.x1 - c.x0) * (c.y2 - c.y1) - (c.y1 - c.y0) * (c.x2 - c.x1) > 0;

/** The rings of the buildings within `reach` of some points, units. */
export type NearBuildings = (
  points: readonly TilePoint[],
  reach?: number,
) => Iterable<readonly (readonly TilePoint[])[]>;

/** How near its kerb a vehicle on the inside of a bend comes, m. */
const KERB_M = 0.5;

/** A tile's buildings, to ask which are near a place. */
export function buildingsNear(
  buildings: readonly (readonly (readonly TilePoint[])[])[],
  unitMeters: number,
): NearBuildings {
  // A coarse tile's rounding is more than what streets look for beside them.
  if (unitMeters > KERB_M) return () => [];
  const squares: { rings: (typeof buildings)[number]; bounds: ReturnType<typeof boundsOf> }[][] =
    [];
  for (const rings of buildings) {
    const building = { rings, bounds: boundsOf(rings.flat()) };
    eachSquare(building.bounds, 0, (at) => (squares[at] ??= []).push(building));
  }
  return (points, reach = 0) => {
    const box = boundsOf(points);
    const near = new Set<(typeof buildings)[number]>();
    eachSquare(box, reach, (at) => {
      for (const { rings, bounds } of squares[at] ?? []) {
        const [west, north, east, south] = bounds;
        if (west <= box[2] + reach && east >= box[0] - reach)
          if (north <= box[3] + reach && south >= box[1] - reach) near.add(rings);
      }
    });
    return near;
  };
}

/**
 * Whether a curve leaves the vehicles on the inside of it clear of the buildings, in a street
 * `width` m wide. The street itself may reach a little farther: they hide that.
 */
export function roomBeside(
  buildings: NearBuildings,
  unitMeters: number,
): (curve: Curve, width: number) => boolean {
  return (curve, width) => {
    const { x0, y0, x1, y1, x2, y2, before, after } = curve;
    const reach = Math.max(0, width / 2 - KERB_M) / unitMeters;
    const near = [...buildings([point(x0, y0), point(x1, y1), point(x2, y2)], reach)];
    if (!near.length) return true;
    const right = turnsRight(curve) ? reach : -reach;
    const length = before + after;
    const steps = Math.ceil((length * unitMeters) / GAP_M);
    const pose = { x: 0, y: 0, hx: 0, hy: 0 };
    for (let i = 0; i <= steps; i++) {
      const { x, y, hx, hy } = curvePose(curve, (length * i) / steps - before, pose);
      const side = point(x - hy * right, y + hx * right);
      if (near.some((rings) => insidePolygon(rings, side))) return false;
    }
    return true;
  };
}

/** Whether a curve is tighter than something `beside` its street, units to the left, is away. */
function loops({ curve, turn }: Bend, beside: number) {
  // It is tightest in its middle.
  const tightest = curve.radius * Math.cos(turn / 2);
  return turnsRight(curve) === beside < 0 && Math.abs(beside) >= tightest;
}

/** How closely a line keeps to the curves of its bends. */
export type Rounding = {
  /** How much it may turn at a point, radians. */
  step: number;
  /** How far off a curve it may pass, m, or leave a bend its corner. */
  off: number;
};

export type RoundedLine = {
  points: TilePoint[];
  /** How far along the street's own line each of them is, units. */
  at: number[];
};

/**
 * A street's line with its bends rounded. It touches each curve, and its straights are where they
 * were.
 *
 * For something that follows the street `beside` it, units to its left, a bend is only rounded if
 * that has a curve to follow too: past the middle of a tight one it would loop.
 */
export function roundLine(
  { points, bends }: RoadPath,
  unitMeters: number,
  { step, off }: Rounding,
  beside = 0,
): RoundedLine {
  const out: RoundedLine = { points: [], at: [] };
  const gap = Math.max(GAP, GAP_M / unitMeters);
  const add = (x: number, y: number, at: number) => {
    out.points.push({ x, y });
    out.at.push(at);
  };
  let along = 0;
  points.forEach((p, i) => {
    if (i > 0) along += Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y);
    const bend = bends[i];
    if (!bend || bend.shift <= off || loops(bend, beside)) {
      add(p.x, p.y, along);
      return;
    }
    const { curve, from, to, turn, shift } = bend;
    const count = Math.min(
      Math.max(Math.ceil(Math.sqrt(shift / off)), Math.ceil(turn / step)),
      Math.max(2, Math.floor((curve.before + curve.after) / gap)),
    );
    const half = from === 0 || to === 0;
    // Two streets that share a bend part in the middle of it, each with as many of its corners.
    const corners = curveCorners(curve, half ? 2 * Math.ceil(count / 2) : count);
    const middle = curvePose(curve, 0, { x: 0, y: 0, hx: 0, hy: 0 });
    if (from === 0) add(middle.x, middle.y, along);
    for (const { x, y, at } of corners) if (at > from && at < to) add(x, y, along + at);
    if (to === 0) add(middle.x, middle.y, along);
  });
  return out;
}
