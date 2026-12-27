/**
 * Ropes, barriers, and kites on their strings.
 */
import { BIRD_SHADOW } from '../../life/config';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { KITE_FORMS, kiteTail, stringMarks } from '../kites';
import { pxOf } from './facing';
import { TALL } from './figures';
import { CREAM } from './looks';
import type { Pen } from './pen';
import { figure, mark } from './stamp';

/** A kite's string, bright enough to be followed from hand to kite; and how much of it is left out where its holder is, characters. */
const STRING = { color: 0xe4e9ee, hand: [2, 2, 1, 1, 1] } as const;

/**
 * How many columns or rows a kite is from the middle of the child who has it, for each of `SIZES`: in
 * the hand, right beside them, and from where on a whole one leaves all of them to be seen.
 */
const KITE_ROOM = [
  { hand: [3.5, 2], whole: [7, 5] },
  { hand: [3.5, 2], whole: [6, 4] },
  { hand: [2.5, 2], whole: [4, 4] },
  { hand: [1.5, 1], whole: [2.5, 2.5] },
  { hand: [1.5, 1], whole: [2.5, 2] },
] as const;

/** How many times a second one that has torn off is seen from another side. */
const TUMBLES = 6;

/** A rope, a pole, a barrier: a character for each column or row it runs through. */
export function line(
  pen: Pen,
  { points, paints: along, short }: NonNullable<VisibleAgent['line']>,
) {
  const { box } = pen;
  let n = 0;
  let from = pxOf(pen, ...points[0]!);
  for (const point of points.slice(1)) {
    const to = pxOf(pen, ...point);
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const [ax, ay] = [Math.abs(dx) / box[0], Math.abs(dy) / box[1]];
    const long = Math.max(ax, ay);
    const steps = short ? Math.round(long) : Math.max(1, Math.round(long));
    // Those of a barrier keep their places while it comes down.
    const by = short ? 1 / Math.max(1, long) : 1 / steps;
    // The barrier of a crossing is a bar.
    const lean = short
      ? '#'
      : ay < ax * 0.25
        ? '-'
        : ax < ay * 0.6
          ? '|'
          : dx * dy < 0
            ? '/'
            : '\\';
    for (let i = n ? 1 : 0; i <= steps; i++) {
      const paint = pen.paintOf(along[n++ % along.length]);
      const x = from[0] + dx * i * by,
        y = from[1] + dy * i * by;
      // Each where the rope is, whoever pulls at its ends.
      pen.anchor = undefined;
      mark(pen, lean, x, y, paint);
    }
    from = to;
  }
}

/** It goes along with the hand that holds it, wherever that is between the ground's characters. */
export function kiteString(pen: Pen, { points }: NonNullable<VisibleAgent['line']>) {
  const { box } = pen;
  const [x, y] = pxOf(pen, ...points[0]!);
  const fromHand = points.map((point): [number, number] => {
    const at = pxOf(pen, ...point);
    return [(at[0] - x) / box[0] + 0.5, (at[1] - y) / box[1] + 0.5];
  });
  for (const { glyph, col, row } of stringMarks(fromHand).slice(STRING.hand[pen.size]))
    mark(pen, glyph, x + col * box[0], y + row * box[1], STRING.color);
}

/**
 * It hangs downwind of its holder, and its tail downwind of it. Where that would cover them it is at
 * its smallest, without a tail, and beside them.
 */
export function kite(
  pen: Pen,
  {
    off = Infinity,
    held,
    form = 'diamond',
    trim,
    bend = 0,
    high = 1,
    loose,
  }: NonNullable<VisibleAgent['kite']>,
  x: number,
  y: number,
  paint: number,
) {
  const { box, fx, fy, size, time, wide } = pen;
  const [{ hand }, { whole }] = [KITE_ROOM[Math.min(pen.holder, 2)]!, KITE_ROOM[size]!];
  const accent = trim === undefined ? CREAM : pen.paintOf(trim);
  /** How far off that many columns or rows are, m. */
  const clear = ([cols, rows]: readonly [number, number]) =>
    Math.min((cols * box[0]) / Math.abs(fx), (rows * box[1]) / Math.abs(fy));
  if ((held && loose !== 'lies') || off < clear(whole)) {
    const by = Math.max(0, clear(hand) - off);
    // Whoever has it clears the ground round them, but not of that.
    pen.flags |= Flag.bare;
    pen.nearer = 6;
    pen.casting = { height: TALL.thin, up: TALL.hand };
    figure(pen, KITE_FORMS[form], 0, x + fx * by, y + fy * by, paint, accent, 0, paint, 0, 3);
    pen.nearer = 0;
    return;
  }
  // As it tumbles it turns its edge up time and again.
  const as = size + +(loose === 'falls' && Math.floor(time * TUMBLES) % 3 === 2);
  pen.tying = true;
  // Its nose is away from its tail.
  pen.aside = 4;
  pen.casting = { height: TALL.thin, up: loose === 'lies' ? 0 : high * BIRD_SHADOW.kite };
  figure(pen, KITE_FORMS[form], 0, x, y, paint, accent, 0, paint, 0, as);
  pen.aside = 0;
  const along = [fx / box[0], fy / box[1]] as const;
  for (const { glyph, col, row } of kiteTail(as, along, loose === 'lies' ? 0 : time, bend * wide))
    mark(pen, glyph, x + col * box[0], y + row * box[1], paint);
  pen.tying = false;
  pen.tied = undefined;
}
