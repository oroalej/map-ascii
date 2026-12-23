import { FILLET } from './config';

export type Pose = { x: number; y: number; hx: number; hy: number };
export type Curve = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** How far along the route the curve runs before and after its vertex, in tile units. */
  before: number;
  after: number;
  radius: number;
};

/** How far before and after its vertex a fillet runs, in tile units. */
export const filletLength = (lenIn: number, lenOut: number, pm: number): number =>
  Math.min(FILLET.maxM * pm, lenIn / 2, lenOut / 2);

/**
 * A quadratic between the offset incoming/outgoing tangents, in tile units, running `before`
 * along the route before its vertex and `after` beyond it (`filletLength` for a symmetric one).
 * Undefined when the offset tangents meet outside the fillet's own span, which would loop the
 * path backwards.
 */
export function fillet(
  x: number,
  y: number,
  ux: number,
  uy: number,
  wx: number,
  wy: number,
  before: number,
  after: number,
  offsetIn: number,
  offsetOut: number,
  pm: number,
): Curve | undefined {
  const dot = Math.max(-1, Math.min(1, ux * wx + uy * wy));
  const theta = Math.acos(dot),
    degrees = (theta * 180) / Math.PI;
  if (
    degrees < FILLET.minAngle ||
    degrees > FILLET.maxAngle ||
    Math.min(before, after) < FILLET.padM * pm
  )
    return;
  const ax = x - uy * offsetIn,
    ay = y + ux * offsetIn;
  const bx = x - wy * offsetOut,
    by = y + wx * offsetOut;
  const cross = ux * wy - uy * wx;
  const t = ((bx - ax) * wy - (by - ay) * wx) / cross;
  // The control point must lie past the curve's start on the way in and before its end on the
  // way out; otherwise the quadratic overshoots and the heading swings round.
  const beyond = (ax + ux * t - bx) * wx + (ay + uy * t - by) * wy;
  if (t <= -before || beyond >= after) return;
  const x0 = ax - ux * before,
    y0 = ay - uy * before;
  const x1 = ax + ux * t,
    y1 = ay + uy * t;
  const x2 = bx + wx * after,
    y2 = by + wy * after;
  const radius =
    Math.min(Math.hypot(x1 - x0, y1 - y0), Math.hypot(x2 - x1, y2 - y1)) / Math.tan(theta / 2);
  return { x0, y0, x1, y1, x2, y2, before, after, radius };
}

export function curvePose(c: Curve, signedDistance: number, out: Pose): Pose {
  const t = Math.max(0, Math.min(1, (signedDistance + c.before) / (c.before + c.after)));
  const a = 1 - t;
  out.x = a * a * c.x0 + 2 * a * t * c.x1 + t * t * c.x2;
  out.y = a * a * c.y0 + 2 * a * t * c.y1 + t * t * c.y2;
  const dx = a * (c.x1 - c.x0) + t * (c.x2 - c.x1);
  const dy = a * (c.y1 - c.y0) + t * (c.y2 - c.y1);
  const length = Math.hypot(dx, dy);
  out.hx = dx / length;
  out.hy = dy / length;
  return out;
}

/**
 * A curve as the corners of a line that touches it all along: `count` of them, each turning it by
 * as much, and how far along the curve each one comes, as `curvePose` takes it.
 */
export function curveCorners(c: Curve, count: number): { x: number; y: number; at: number }[] {
  const ux = c.x1 - c.x0,
    uy = c.y1 - c.y0,
    wx = c.x2 - c.x1,
    wy = c.y2 - c.y1;
  const into = Math.hypot(ux, uy),
    on = Math.hypot(wx, wy);
  const turn = Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy));
  /** Where the curve has turned this share of its way: its heading is a mix of the two tangents'. */
  const turned = (share: number) => {
    const done = into * Math.sin(turn * share),
      left = on * Math.sin(turn * (1 - share));
    return done / (done + left);
  };
  return Array.from({ length: count }, (_, i) => {
    const s = turned(i / count),
      t = turned((i + 1) / count);
    // Where the curve's tangents at the two shares meet.
    const a = (1 - s) * (1 - t),
      b = s * (1 - t) + t * (1 - s),
      d = s * t;
    return {
      x: a * c.x0 + b * c.x1 + d * c.x2,
      y: a * c.y0 + b * c.y1 + d * c.y2,
      at: ((s + t) / 2) * (c.before + c.after) - c.before,
    };
  });
}

/** The road through a corner, in tile units: where its middle runs, which every lane keeps beside. */
export type Corner = {
  /** A cubic's points, from where the corner starts to where it ends. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x3: number;
  y3: number;
  /** How far along the route it runs before and after its vertex. */
  before: number;
  after: number;
  /** How far right of the middle of either road it starts and ends. */
  shiftIn: number;
  shiftOut: number;
  /** How much further out than its lane it runs, for want of room on the inside of the turn. */
  beside: number;
  /** How far the road turns, radians, right being positive. */
  turn: number;
  /** Its least radius, and its length. */
  radius: number;
  length: number;
  /** The cubic's parameter at even steps of its length, so it is driven at an even pace. */
  pace: Float64Array;
};

/** Even steps of its length that a corner's pace is kept at. */
const PACE_STEPS = 16;
/** Finer steps, to measure that length along. */
const LENGTH_STEPS = 64;
/** A quadratic drawn as a cubic: how far towards the vertex its inner points lie. */
const QUADRATIC = 2 / 3;

/**
 * The corner at (`x`, `y`) between a road that arrives along (`ux`, `uy`) and one that leaves along
 * (`wx`, `wy`): `fillet`'s curve down the middle of the road, or with `round` nearer an arc, which
 * turns no tighter in its middle than at its ends. `shiftIn` and `shiftOut` move the two roads
 * right, tile units: a lane that has to come in or go out further over turns later or sooner for it.
 */
export function cornerCurve(
  x: number,
  y: number,
  ux: number,
  uy: number,
  wx: number,
  wy: number,
  before: number,
  after: number,
  round = false,
  shiftIn = 0,
  shiftOut = 0,
): Corner {
  const cross = ux * wy - uy * wx;
  const turn = Math.atan2(cross, ux * wx + uy * wy);
  const theta = Math.abs(turn);
  const x0 = x - ux * before - uy * shiftIn,
    y0 = y - uy * before + ux * shiftIn,
    x3 = x + wx * after - wy * shiftOut,
    y3 = y + wy * after + wx * shiftOut;
  let first = before,
    second = after;
  if (shiftIn || shiftOut) {
    // Where the two roads meet now, from the start and from the end.
    first = ((x3 - x0) * wy - (y3 - y0) * wx) / cross;
    second = ((x3 - x0) * uy - (y3 - y0) * ux) / -cross;
  }
  const reach =
    round && theta > 1e-6 ? (4 * Math.tan(theta / 4)) / (3 * Math.tan(theta / 2)) : QUADRATIC;
  first *= reach;
  second *= reach;
  // They may hardly meet in between, or not at all: then it swings over from one to the other.
  const least = Math.hypot(x3 - x0, y3 - y0) / 4;
  if (Math.min(first, second) < least) {
    first = Math.max(least, Math.min(first, 1.5 * least));
    second = Math.max(least, Math.min(second, 1.5 * least));
  }
  const c: Corner = {
    x0,
    y0,
    x1: x0 + ux * first,
    y1: y0 + uy * first,
    x2: x3 - wx * second,
    y2: y3 - wy * second,
    x3,
    y3,
    before,
    after,
    shiftIn,
    shiftOut,
    beside: 0,
    turn,
    radius: Infinity,
    length: 0,
    pace: new Float64Array(PACE_STEPS + 1),
  };
  const lengths = new Float64Array(LENGTH_STEPS + 1);
  const at: Pose = { x: c.x0, y: c.y0, hx: 0, hy: 0 };
  for (let i = 0; i <= LENGTH_STEPS; i++) {
    const px = at.x,
      py = at.y;
    c.radius = Math.min(c.radius, cubicAt(c, i / LENGTH_STEPS, at));
    if (i) lengths[i] = lengths[i - 1]! + Math.hypot(at.x - px, at.y - py);
  }
  c.length = lengths[LENGTH_STEPS]!;
  for (let step = 1, i = 1; step <= PACE_STEPS; step++) {
    const goal = (c.length * step) / PACE_STEPS;
    while (i < LENGTH_STEPS && lengths[i]! < goal) i++;
    const share = (goal - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]! || 1);
    c.pace[step] = (i - 1 + share) / LENGTH_STEPS;
  }
  c.pace[PACE_STEPS] = 1;
  return c;
}

/** Where a corner's middle is at parameter `t`, and which way it goes; returns its radius there. */
function cubicAt(c: Corner, t: number, out: Pose): number {
  const a = 1 - t;
  out.x = a * a * (a * c.x0 + 3 * t * c.x1) + t * t * (3 * a * c.x2 + t * c.x3);
  out.y = a * a * (a * c.y0 + 3 * t * c.y1) + t * t * (3 * a * c.y2 + t * c.y3);
  const ax = c.x1 - c.x0,
    ay = c.y1 - c.y0,
    bx = c.x2 - c.x1,
    by = c.y2 - c.y1,
    dx = c.x3 - c.x2,
    dy = c.y3 - c.y2;
  const vx = a * a * ax + 2 * a * t * bx + t * t * dx,
    vy = a * a * ay + 2 * a * t * by + t * t * dy;
  const speed = Math.hypot(vx, vy);
  out.hx = vx / speed;
  out.hy = vy / speed;
  const bend = vx * (a * (by - ay) + t * (dy - by)) - vy * (a * (bx - ax) + t * (dx - bx));
  return bend ? (1.5 * speed ** 3) / Math.abs(bend) : Infinity;
}

/**
 * A lane's pose `distance` along the route from the corner's vertex (negative before it), `offset`
 * right of the road's middle, both in tile units.
 */
export function cornerPose(c: Corner, distance: number, offset: number, out: Pose): Pose {
  const at = Math.max(0, Math.min(1, (distance + c.before) / (c.before + c.after))) * PACE_STEPS;
  const i = Math.min(PACE_STEPS - 1, Math.floor(at));
  cubicAt(c, c.pace[i]! + (c.pace[i + 1]! - c.pace[i]!) * (at - i), out);
  out.x -= out.hy * offset;
  out.y += out.hx * offset;
  return out;
}

/**
 * How far before and after each point of a line (`points`, x and y in turn, tile units) its bend
 * runs. Two bends share the road between them by how far each has to turn, so both turn equally
 * tight, but a gentle one keeps up to a third to be driven at pace: it needs little, and another
 * bend hardly misses it. At the line's own ends, how much of its first and last segment is left for a
 * corner there.
 */
export function bendReaches(points: ArrayLike<number>, perMeter: number): Float64Array {
  const count = points.length / 2;
  const out = new Float64Array(count),
    legs = new Float64Array(Math.max(0, count - 1));
  for (let i = 0; i + 1 < count; i++)
    legs[i] = Math.hypot(
      points[i * 2 + 2]! - points[i * 2]!,
      points[i * 2 + 3]! - points[i * 2 + 1]!,
    );
  // What a bend needs of its road for each metre of radius; at an end, a square corner's.
  const need = new Float64Array(count).fill(1);
  for (let i = 1; i + 1 < count; i++) {
    const ux = points[i * 2]! - points[i * 2 - 2]!,
      uy = points[i * 2 + 1]! - points[i * 2 - 1]!,
      wx = points[i * 2 + 2]! - points[i * 2]!,
      wy = points[i * 2 + 3]! - points[i * 2 + 1]!;
    const turn = Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy));
    need[i] = Math.tan(Math.min(turn, (FILLET.maxAngle * Math.PI) / 180) / 2);
  }
  /** What the bend at `i` gets of segment `leg`, which it shares with the one at `j`. */
  const share = (i: number, j: number, leg: number) => {
    const own = need[i]!,
      other = need[j]!,
      gentle = Math.min(own, other);
    if (!gentle) return own ? leg : 0;
    const bends = Math.min(i, j) > 0 && Math.max(i, j) + 1 < count;
    const least = bends ? Math.min(leg / 3, FILLET.easyRadiusM * gentle * perMeter) : 0,
      given = Math.max(least, (leg * gentle) / (own + other));
    return own <= other ? given : leg - given;
  };
  const most = (i: number) => Math.min(FILLET.maxM, FILLET.maxRadiusM * need[i]!) * perMeter;
  for (let i = 0; i < count; i++)
    out[i] = Math.min(
      most(i),
      i ? share(i, i - 1, legs[i - 1]!) : Infinity,
      i + 1 < count ? share(i, i + 1, legs[i]!) : Infinity,
    );
  // What a bend's other side keeps it from using goes to its neighbours, the tightest first.
  const inner: number[] = [];
  for (let i = 1; i + 1 < count; i++) if (need[i]) inner.push(i);
  for (const i of inner.sort((a, b) => out[a]! / need[a]! - out[b]! / need[b]! || a - b))
    out[i] = Math.min(most(i), legs[i - 1]! - out[i - 1]!, legs[i]! - out[i + 1]!);
  if (count > 2) {
    out[0] = legs[0]! - out[1]!;
    out[count - 1] = legs[count - 2]! - out[count - 2]!;
  } else if (count === 2) out.fill(legs[0]! / 2);
  return out;
}
