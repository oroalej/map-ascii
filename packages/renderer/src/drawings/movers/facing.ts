/**
 * Where things are on the canvas, and which way whoever is laid out (`Pen`) faces.
 */
import type { LifeFocus } from '../../focus';
import { isAfloat } from '../../life/pointed';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { seenAt } from '../../tilt';
import { lowOf } from '../low';
import { HOLD, SWERVE } from './known';
import type { Pen } from './pen';

/**
 * Which of its facings a drawing takes for each step of a turn it heads, clockwise from facing
 * right, and how turned (`artStamp`), by how many facings it has (`facingsOf`).
 */
export const TURNS: Readonly<Record<number, readonly string[]>> = {
  3: '00 23 12 22 02 21 10 20'.split(' '),
  5: '00 33 23 43 12 42 22 32 02 31 21 41 10 40 20 30'.split(' '),
  8: '00 72 62 52 12 42 22 32 02 70 60 50 10 40 20 30'.split(' '),
};

/** Whether a kind of life stays bright while the map is dimmed round it: a flag. */
export const held = (pen: Pen, group: LifeFocus) =>
  pen.focused && pen.frame.heldLife.has(group) ? Flag.held : 0;

/** Where a place is seen on the canvas, px: nearer to its middle than it is, if what is there lies so `low`. */
export function pxOf(pen: Pen, lng: number, lat: number): readonly [number, number] {
  const [col, row] = pen.placement.toCell(lng, lat);
  const [x, y] = [col * pen.view.cellDev.w - pen.grid.shiftX, row * pen.view.cellDev.h - pen.grid.shiftY]; // prettier-ignore
  return pen.low ? seenAt(pen.frame.tilt, [x, y], -pen.low) : [x, y];
}

/** How low what floats there lies on a map that leans, as much as that counts: 0 but on a river. */
export const lowAt = ({ frame }: Pen, at: readonly [number, number]) =>
  frame.sunk && frame.onRiver?.(at) ? lowOf(frame) : 0;

/** Where somebody is seen, canvas px, if they float also on a river under the streets. */
export function placeOf(pen: Pen, agent: VisibleAgent): readonly [number, number] {
  const own = pen.low;
  pen.low = isAfloat(agent) ? lowAt(pen, [agent.lng, agent.lat]) : 0;
  const at = pxOf(pen, agent.lng, agent.lat);
  pen.low = own;
  return at;
}

/** The middle of so many characters from one on, canvas px. */
export const middleOf = (pen: Pen, col: number, row: number, cols: number, rows: number) =>
  [
    (col + cols / 2) * pen.box[0] - pen.offset[0]!,
    (row + rows / 2) * pen.box[1] - pen.offset[1]!,
  ] as const;

/**
 * A place in characters, on the nearest px of the ground, which itself moves by whole ones. Whom
 * the camera follows goes by the screen's, or the two would take turns and it would shiver.
 */
export function inPx(pen: Pen, at: number, axis: 0 | 1) {
  const [size, off] = [pen.box[axis], pen.offset[axis]!];
  return (
    (pen.followed ? Math.round(at * size - off) + Math.floor(off + 0.5) : Math.round(at * size)) /
    size
  );
}

/**
 * Faces it the way it looks, or up the screen if it looks nowhere, or only at where it is: without a way
 * it would have no place either.
 */
export function face(pen: Pen, { lng, lat, ahead, side }: VisibleAgent) {
  const { east, south } = pen;
  pen.fx = ahead ? (ahead[0] - lng) * east : 0;
  pen.fy = ahead ? (ahead[1] - lat) * south : 0;
  if (!pen.fx && !pen.fy) pen.fy = -1 / pen.metersPerPx;
  pen.rx = side ? (side[0] - lng) * east : -pen.fy;
  pen.ry = side ? (side[1] - lat) * south : pen.fx;
}

/** Faces it so many radians clockwise from the right of the screen. */
export function turnTo(pen: Pen, angle: number) {
  const far = Math.hypot(pen.fx, pen.fy);
  [pen.fx, pen.fy] = [far * Math.cos(angle), far * Math.sin(angle)];
  [pen.rx, pen.ry] = [-pen.fy, pen.fx];
}

/** The way it heads, turns clockwise from facing right. */
export const heading = (pen: Pen) => Math.atan2(pen.fy, pen.fx) / (2 * Math.PI) + 1;

/** Which of so many `ways` it is drawn heading, clockwise from facing right. */
export function wayOf(pen: Pen, ways: number) {
  const { time } = pen;
  const turn = heading(pen) * ways;
  let way = Math.round(turn) % ways;
  if (pen.course) {
    // How far it has turned from where it was drawn heading, either way round.
    let off = turn - pen.course.way;
    off -= Math.round(off / ways) * ways;
    const same = pen.course.ways === ways;
    if (same && Math.abs(off) < 0.5 + HOLD) {
      way = pen.course.way;
      pen.course.off = undefined;
    } else if (same && time && time >= pen.course.since) {
      pen.course.off ??= time;
      if (
        pen.course.off - pen.course.since >= SWERVE.after &&
        time - pen.course.off < SWERVE.seconds &&
        Math.abs(off) < 0.5 + (SWERVE.far[ways] ?? 0)
      )
        way = pen.course.way;
    }
    if (!same || way !== pen.course.way || time < pen.course.since) {
      pen.course.since = time;
      pen.course.off = undefined;
    }
    pen.course.ways = ways;
    pen.course.way = way;
  }
  return way;
}
