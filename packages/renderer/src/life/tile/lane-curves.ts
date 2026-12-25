/** The curves that lanes are made of, and what a corner of a road is. */
import { FILLET } from '../config';
import type { Corner, Pose } from '../curves';
import { LANE_BEND } from '../lane-clearance';
import type { WideTurn } from '../wide-turns';

/** Whether a corner turns so little that a vehicle just follows the road round it. */
export const slight = (corner: Corner) => Math.abs(corner.turn) < (FILLET.minAngle * Math.PI) / 180;

/** Over how much of a corner's ends a lane's slope becomes what it is along the curve, m. */
export const SETTLE_M = 3;

/** From 0 to 1, starting and ending level. */
export function smooth(u: number): number {
  const at = Math.max(0, Math.min(1, u));
  return at * at * (3 - 2 * at);
}

/** Turn a pose's nose toward the way its body goes: `slope` metres right per metre on. */
export function turnNose(pose: Pose, slope: number) {
  if (Math.abs(slope) <= 1e-4) return;
  const { hx, hy } = pose;
  const norm = Math.hypot(1, slope);
  pose.hx = (hx - hy * slope) / norm;
  pose.hy = (hy + hx * slope) / norm;
}

/**
 * The lane `x` metres from a vertex (negative before it) where it moves `delta` metres over along a
 * smoothstep centred on the vertex, `half` metres long on either side (`handoffHalf`), and how fast
 * it moves there.
 */
export function acrossVertex(delta: number, x: number, half: number): number {
  return Math.abs(delta) < 1e-3 ? (x < 0 ? 0 : delta) : delta * smooth((x + half) / (2 * half));
}

export function acrossVertexSlope(delta: number, x: number, half: number): number {
  const u = (x + half) / (2 * half);
  return u > 0 && u < 1 && Math.abs(delta) >= 1e-3 ? (delta * 3 * u * (1 - u)) / half : 0;
}

/**
 * How far before and after a vertex a vehicle moves `delta` metres over, m: as gently as
 * `LANE_BEND.handoff` where the shorter of the two lines, `room` metres, has room for it, else no
 * steeper than `LANE_BEND.slope`, or twice that to be done by that line's other end.
 */
export const handoffHalf = (delta: number, room: number) => {
  if (Math.abs(delta) < 1e-3) return 0;
  // A smoothstep's steepest slope is 1.5× its mean.
  const [least, most] = [LANE_BEND.slope, LANE_BEND.handoff].map(
    (slope) => (0.75 * Math.abs(delta)) / slope,
  );
  const half = Math.max(1, least!, Math.min(most!, room / 2));
  return Math.min(LANE_BEND.handoffMaxM / 2, half, Math.max(room, least! / 2));
};

/** How far a line carries its neighbour's bend on before its own lane has it back, m. */
export const carryLength = (delta: number, room: number) =>
  Math.min(
    room,
    LANE_BEND.handoffMaxM,
    Math.max(LANE_BEND.smoothM, (1.5 * Math.abs(delta)) / LANE_BEND.handoff),
  );

/** Where even that touches something, it gets shorter by this until it is this steep. */
export const CARRY = { shorter: 0.8, slope: 0.4 } as const;

/** What is left of a carried bend `u` of its length on: `carry` at first, and at a slope of `run`. */
export const easedCarry = (carry: number, run: number, u: number) =>
  (carry * (1 + 2 * u) + run * u) * (1 - u) ** 2;

/** Where a road turns: the two legs that meet there, tile units, and the way the road takes. */
export type RoadTurn = {
  id: number;
  x: number;
  y: number;
  /** Headings in and out. */
  ux: number;
  uy: number;
  wx: number;
  wy: number;
  /** How much of either leg a corner here may take up, and how long the leg out is. */
  before: number;
  after: number;
  out: number;
  /** How far it turns, radians, right being positive. */
  turn: number;
  /** One line ends here and another starts, or a closed one starts again. */
  joint: boolean;
  /** The road runs on roughly straight, so a bend round an obstacle carries across. */
  straight: boolean;
  /** Too sharp to drive round. */
  back: boolean;
  /** A turn from one street into another, round the kerb between them. */
  kerb: boolean;
  /** Half the width of either road, m. */
  halfIn: number;
  halfOut: number;
  /** How far along the line out it is entered, m. */
  entry: number;
  inLine: number;
  inDir: 1 | -1;
  outLine: number;
  outDir: 1 | -1;
  /** How far its curve runs either side of the vertex, by vehicle kind, tile units. */
  reaches: (number | undefined)[];
  /** The corner by vehicle kind and what lane bends it takes in. */
  corners: Map<number, Corner>;
  /** How a long vehicle swings out for it, by vehicle kind and lanes; null for one that doesn't. */
  wides?: Map<number, WideTurn | null>;
};
