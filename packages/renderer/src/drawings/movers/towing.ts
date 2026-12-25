/**
 * Vehicles that have crashed, and the tow truck that takes them away.
 */
import { CellBit } from '../../life/config';
import type { Towed, Towing, Wreck } from '../../life/crash-look';
import type { VisibleAgent } from '../../life/simulate';
import { type CraftType, VEHICLES } from '../../life/vehicles';
import { Flag } from '../../shaders/drawings/agents';
import { craftStamp } from '../stamps';
import {
  BED,
  bedAt,
  burstMarks,
  cableMarks,
  type Colored,
  highAt,
  steamMarks,
  TOW_COLORS,
  VAPOR,
  winchAt,
} from '../wreck';
import { turnTo } from './facing';
import { LAMPED } from './figures';
import { add, count, TIE, vapor } from './list';
import { CREAM } from './looks';
import type { Pen } from './pen';
import { mark } from './stamp';
import { craft } from './vehicles';

/**
 * The sparks as two vehicles touch, and the steam from under a crushed hood, which goes with the wind:
 * over everyone, and in the characters of the one just laid out, or they would hide some beside them.
 */
export function bumped(
  pen: Pen,
  vehicle: CraftType,
  { end, since, steam = 0 }: Wreck,
  id: number,
  x: number,
  y: number,
) {
  const { box, fx, fy, metersPerPx, time } = pen;
  // Once for the two of them.
  if (end === 'tail' || !time || pen.aloft || pen.measured) return;
  const before = pen.flags;
  const { height, length } = VEHICLES[vehicle];
  const cell = [pen.wide, pen.tall] as const;
  const put = (marks: readonly Colored[], ahead: number, glows: boolean) => {
    for (const { glyph, col, row, color } of marks) {
      pen.flags = CellBit.bird;
      const from = count;
      mark(pen, glyph, x + fx * ahead + col * box[0], y + fy * ahead + row * box[1], color, glows);
      if (!glows && count > from) vapor.push(from);
    }
  };
  pen.body = false;
  pen.base += height;
  put(burstMarks(since, id, cell), length / 2, true);
  if (steam && pen.size <= LAMPED) {
    const way = [fx * metersPerPx, fy * metersPerPx] as const;
    const wind = pen.frame.weather.wind ?? undefined;
    put(steamMarks(time, id, steam, cell, way, wind), length / 2 - VAPOR.hood, false);
  }
  pen.base -= height;
  pen.flags = before;
}

/** Where a car is that a tow truck has, canvas px from where that is. */
const loaded = (pen: Pen, { back, right }: Pick<Towed, 'back' | 'right'>, x: number, y: number) =>
  [x - pen.fx * back + pen.rx * right, y - pen.fy * back + pen.ry * right] as const;

/**
 * What a tow truck has behind its cab: its bed while that is off the frame, the cable from the winch,
 * and the car it takes away, which looks as it did on the street. They are where they are, however the
 * truck's drawing had to be turned, or the car would jump as it is hooked on; but they lie as that does.
 */
export function towing(
  pen: Pen,
  agent: VisibleAgent,
  { bed, hook, winds, load }: Towing,
  first: number,
  x: number,
  y: number,
) {
  const { box, tall, wide } = pen;
  const { lng, lat } = agent;
  const on = pen.flags | Flag.bare;
  const by = (back: number, right = 0) => loaded(pen, { back, right }, x, y);
  // Its marks lie on its bed, and beyond that on the street, where whoever is there is over them.
  const put = (glyph: string, px: number, py: number, color: number, onBed = true) => {
    pen.flags = on;
    pen.body = onBed;
    pen.base = onBed ? highAt(0, 0) : 0;
    mark(pen, glyph, px, py, color);
    pen.base = 0;
  };
  /** All of this goes with the truck, if that is on the screen: up in the hand, and over people. */
  const goes = () => (pen.riding = count > first);
  if (pen.aloft) pen.carried = pen.lifted;
  const middle = by(bedAt(bed));
  if (pen.anchor) {
    // The car keeps its place on the bed as that slides, and doesn't step when the bed doesn't.
    const [left, top, col, row] = pen.anchor;
    const [u, v] = [(middle[0] - x) / box[0], (middle[1] - y) / box[1]];
    pen.anchor = [left + u, top + v, col + Math.round(u + TIE), row + Math.round(v + TIE)];
  }
  pen.flags = on;
  if (bed) {
    const { length, width } = BED;
    const angle = pen.drawnAt;
    goes();
    pen.casting = { height: 0.3, length, width, up: highAt(bedAt(bed), bed) };
    add(
      pen,
      `bed/${angle}`,
      () => craftStamp('towtruck', 0, angle, [wide, tall], false, 0, BED),
      ...middle,
      ...([pen.paintOf(agent.paint), CREAM, CREAM] as const),
      wide + tall,
    );
  }
  goes();
  const winch = by(winchAt(bed));
  if (pen.size < 3 && winds) put('%#'[Math.floor(pen.time * 3) & 1]!, ...winch, TOW_COLORS.winch);
  if (hook) {
    const [px, py] = by(hook.back, hook.right);
    const marks = cableMarks((px - winch[0]) / box[0], (py - winch[1]) / box[1]);
    const ends = Math.hypot(
      ...by(bedAt(bed) + BED.length / 2).map((at, i) => at - winch[i as 0 | 1]),
    );
    for (const { glyph, col, row } of marks.slice(1))
      put(
        glyph,
        winch[0] + col * box[0],
        winch[1] + row * box[1],
        TOW_COLORS.cable,
        Math.hypot(col * box[0], row * box[1]) < ends,
      );
  }
  if (load) {
    const { vehicle, paint, look: drawSeed, lamps, wreck, back, turn } = load;
    pen.body = true;
    pen.flags = on;
    // No shadow would do for one that lies right on the street.
    pen.raised = Math.max(0.01, highAt(back, bed));
    pen.course = undefined;
    const at = loaded(pen, load, x, y);
    turnTo(pen, pen.drawnAt + turn);
    goes();
    craft(
      pen,
      { kind: 'vehicle', lng, lat, flap: 0, vehicle, paint, drawSeed, lamps, wreck },
      vehicle,
      ...at,
    );
    pen.raised = 0;
    if (wreck) bumped(pen, vehicle, wreck, drawSeed ?? 0, ...at);
  }
  pen.riding = false;
  pen.carried = undefined;
}
