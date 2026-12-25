/**
 * Puts a drawing into the frame's list (list.ts): one of the figures drawn by hand (`figure`), or a
 * single character (`mark`).
 */
import { Flag } from '../../shaders/drawings/agents';
import {
  artStamp,
  eyed,
  facingsOf,
  type Figure,
  type FigureName,
  lamped,
  type Lamps,
  sizesOf,
} from '../stamps';
import { TURNS, wayOf } from './facing';
import { add } from './list';
import { CREAM, HAIR } from './looks';
import type { Pen } from './pen';
import { dressed } from './wear';

export const burning = (lamps?: Lamps) =>
  lamps
    ? `/${+!!lamps.left}${+!!lamps.right}${lamps.ends ?? 2}${lamps.brake ? 'b' : lamps.reverse ? 'r' : (lamps.tails ?? 0)}${lamps.flash ? 'f' : ''}`
    : '';

/**
 * One drawn by hand, turned the way it heads, or as `turn` says; `step` picks among its steps, and
 * `worn` (`WORN`) goes over it.
 */
export function figure(
  pen: Pen,
  name: FigureName | Figure,
  step: number,
  x: number,
  y: number,
  paint: number,
  accent = CREAM,
  turn = 0,
  crown = HAIR,
  worn = 0,
  as = pen.size,
  lamps?: Lamps,
  wears: readonly Figure[] = [],
) {
  const { box } = pen;
  const drawings = sizesOf(name)[as] ?? sizesOf(name).at(-1)!;
  const facings = facingsOf(name);
  let steps = drawings.length,
    facing = 0,
    angle = 0;
  // A stall looks the same whichever way it faces: its many drawings are what it sells.
  if (steps >= facings && name !== 'cart') {
    const turns = TURNS[facings]!;
    const ways = turns.length;
    const way = wayOf(pen, ways) + ((pen.aside + pen.spin) * ways) / 8;
    const looks = turns[((way % ways) + ways) % ways]!;
    steps /= facings;
    facing = +looks[0]!;
    turn += +looks[1]!;
    angle = (way / ways) * 2 * Math.PI;
  }
  step %= steps;
  const drawing = drawings[facing * steps + step]!;
  const own = () =>
    artStamp(
      worn || wears.length ? dressed(drawing, worn, as, facing, step, wears) : drawing,
      turn,
    );
  if (lamps && pen.casting) pen.casting.rim = 2;
  const shining = pen.eyes;
  const plain = shining ? () => eyed(own(), shining) : own;
  if (pen.stand && typeof name === 'string' && !pen.form) {
    const { height = 1, up = 0 } = pen.casting ?? {};
    pen.form = pen.stand.bodyForm(pen, name, height + up);
  }
  const [key, over] = [typeof name === 'string' ? name : name.key, wears.map(({ key }) => key)];
  add(
    pen,
    `${key}${as}/${facing * steps + step}/${turn}/${worn}${over.join('')}${burning(lamps)}${pen.eyes ?? ''}`,
    () => (lamps ? lamped(plain(), angle, box[1] / box[0], lamps) : plain()),
    x,
    y,
    paint,
    accent,
    crown,
  );
}

/** One character, right on the ground: with a margin, those of a rope would rub each other out. */
export function mark(pen: Pen, glyph: string, x: number, y: number, paint: number, glows = false) {
  pen.flags |= Flag.bare;
  const role = glows ? 'G' : 'p';
  add(
    pen,
    `${glyph}${glows ? role : ''}`,
    () => artStamp([[glyph, role]]),
    x,
    y,
    paint,
    paint,
    paint,
  );
}
