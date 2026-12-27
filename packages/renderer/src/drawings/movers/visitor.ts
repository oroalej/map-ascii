/**
 * What is laid out for the visitor: brackets round whom the camera follows, what answers their clicks,
 * and whoever is in their hand.
 */
import type { CarriedLook } from '../../carry';
import { TINY } from '../../characters';
import { BIRD_SPECIES_ORDER } from '../../life/birds';
import { CellBit } from '../../life/config';
import type { VisibleAgent } from '../../life/simulate';
import { Together } from '../../rise/calm';
import { Flag } from '../../shaders/drawings/agents';
import { raisedOf, seenAt } from '../../tilt';
import { gliderOf, GLIDES } from '../glide';
import { artStamp, type Stamp } from '../stamps';
import { WINGS } from './animals';
import { lowAt, middleOf, placeOf, pxOf } from './facing';
import { FOLLOWED, LAID } from './figures';
import { layOne } from './lay';
import { add, count, list, takeBack } from './list';
import { vivid } from './looks';
import type { Pen } from './pen';
import { STRIDE } from './sheet';
import { figure, mark } from './stamp';

/**
 * The shadow under whom the visitor carries: how many columns, on foot and on wheels, for each of
 * `SIZES`, and how many more for each one of a family. It has two rows in the closest.
 */
const SHADOW = { foot: [5, 4, 3, 1, 1], wheels: [9, 6, 4, 2, 1], more: [6, 4, 4, 2, 2] } as const;

const SHADE = 0x3a4048;

/** Stars round the head of whoever is dizzy: how far, in columns and rows, for each of `SIZES`. */
const STARS = {
  marks: ['*', '+', "'"],
  /** How high over whoever is dizzy, m. */
  high: 1.7,
  color: 0xffe08a,
  turns: 0.8,
  round: [[4, 1.6], [3, 1.3], [3, 1], [2, 1], [2, 1]], // prettier-ignore
} as const;

/** Brackets round whom the camera follows, clear of what is drawn of them. */
export function bracket(pen: Pen, agent: VisibleAgent) {
  const { box } = pen;
  // Laid out once more, for its size only: without the drops its wheels throw up, a hat ahead, or
  // the light and the steam round a vendor; and as if it drove, for its bay is taken: by itself.
  const [from, sunny] = [count, pen.shines];
  pen.shines = false;
  const peddler = agent.peddler && { ...agent.peddler, lamp: 0, steams: undefined };
  pen.measured = true;
  layOne(pen, {
    ...agent,
    peddler,
    parked: false,
    speed: 0,
    hat: undefined,
    dropped: undefined,
    soaked: 0,
  });
  pen.measured = false;
  pen.shines = sunny;
  let left = Infinity,
    right = -Infinity,
    down = 0;
  for (let at = from * STRIDE; at < count * STRIDE; at += STRIDE) {
    const [x, y] = pen.stand?.awayOf(pen.frame, at / STRIDE) ?? [0, 0];
    left = Math.min(left, list[at]! + Math.min(0, x));
    right = Math.max(right, list[at]! + list[at + 4]! + Math.max(0, x));
    if (Math.abs(y) > Math.abs(down)) down = y;
  }
  takeBack(from);
  if (left > right) return;
  // Half way up whoever stands up.
  const y = placeOf(pen, agent)[1] + Math.round(down / 2) * box[1];
  pen.flags = agent.kind === 'bird' ? CellBit.bird : CellBit.person | Flag.whole;
  mark(pen, '[', (left - 0.5) * box[0] - pen.offset[0]!, y, FOLLOWED);
  mark(pen, ']', (right + 0.5) * box[0] - pen.offset[0]!, y, FOLLOWED);
}

/** The smoke and the dust that stand over a map that leans. */
const rising = new Together();

/** What answers the visitor's clicks: right on the ground, or `over` everyone, or `above` the birds too. */
export function touched(pen: Pen, over: boolean, above = false) {
  const { box, frame, metersPerPx } = pen;
  const { base } = frame;
  pen.long = 0;
  pen.owner = -1;
  for (const touch of frame.touches ?? []) {
    if (!touch.draw || (touch.layer === 'over') !== over || !!touch.above !== above) continue;
    // What lies on a river is as low as that.
    const floats = (touch.layer === 'water' || touch.floats) && !touch.high;
    pen.low = floats ? lowAt(pen, touch.at) : 0;
    const foot = pxOf(pen, ...touch.at);
    pen.low = 0;
    const [x, y] = seenAt(frame.tilt, foot, touch.high);
    const on = LAID[touch.layer];
    const at = (across: number, down: number) => [x + across * box[0], y + down * box[1]] as const;
    const slides = !!touch.glides && pen.gliding && GLIDES.touches;
    // They are part of the ground, or lie over whoever moves; but for those that go somewhere, only
    // their birds glide.
    pen.body = pen.followed = false;
    pen.below = !!touch.under;
    pen.mingles = !!touch.mingles;
    pen.anchor = undefined;
    const lie = () => {
      pen.flags = touch.fore ? on | Flag.fore : on;
      pen.glides = slides;
      pen.standing = !over && !slides;
      pen.flat = pen.standing && pen.below;
      pen.base = touch.up ?? 0;
    };
    touch.draw({
      age: touch.age,
      wide: pen.wide,
      tall: pen.tall,
      night: 1 - frame.daylight,
      mark(glyph, across, down, color, glows = false, up) {
        if (touch.calm) {
          const [col, row] = at(across, down).map((px, i) => Math.round((px + pen.offset[i]!) / box[i]! - 0.5)) as [number, number]; // prettier-ignore
          if (col >= 0 && row >= 0 && col < pen.slots[0] && row < pen.slots[1])
            rising.put(col + base[0]!, row + base[1]!, glyph, color, glows);
          return;
        }
        lie();
        if (touch.glides === 'apart') pen.anchor = undefined;
        const place = at(across, down);
        const seen = up ? seenAt(frame.tilt, place, raisedOf(up)) : place;
        mark(pen, glyph, ...seen, color, glows);
      },
      art({ key, art, bare }, across, down, [paint, accent = paint, crown = paint]) {
        lie();
        if (bare) pen.flags |= Flag.bare;
        add(pen, `art/${key}`, () => artStamp(art()), ...at(across, down), paint, accent, crown);
      },
      bird(across, down, [east, south], wings) {
        pen.flags = CellBit.bird;
        pen.glides = pen.gliding && GLIDES.birds;
        const theirs = pen.anchor;
        pen.anchor = undefined;
        [pen.fx, pen.fy] = [east / metersPerPx, south / metersPerPx];
        const maya = BIRD_SPECIES_ORDER.indexOf('maya') * 6;
        const paints = [vivid(pen.feathers, maya), vivid(pen.feathers, maya + 3)] as const;
        figure(pen, 'maya', WINGS[wings & 3]!, ...at(across, down), ...paints);
        pen.anchor = theirs;
      },
    });
  }
  pen.below = pen.flat = pen.mingles = false;
  pen.base = 0;
  if (!over || above) return;
  pen.flags = LAID.over;
  pen.body = pen.followed = pen.glides = pen.standing = false;
  rising.show(pen.wide, pen.time, 1 - frame.daylight, ({ col, row, glyph, color, glows }) =>
    mark(pen, glyph, ...middleOf(pen, col - base[0]!, row - base[1]!, 1, 1), color, glows),
  );
}

export function stars(pen: Pen, agent: VisibleAgent) {
  const { box } = pen;
  if (pen.wide > TINY.foot) return;
  const [x, y] = placeOf(pen, agent);
  const wider = agent.vehicle ? 1.5 : 1;
  const [cols, rows] = STARS.round[pen.size]!;
  pen.body = pen.standing = pen.followed = false;
  pen.glides = pen.gliding && GLIDES[gliderOf(agent)];
  STARS.marks.forEach((star, i) => {
    const turn = 2 * Math.PI * (pen.time * STARS.turns + i / STARS.marks.length);
    const [across, down] = [Math.cos(turn) * cols * wider, Math.sin(turn) * rows * wider];
    pen.flags = CellBit.bird;
    pen.anchor = undefined;
    pen.base = STARS.high;
    mark(pen, star, x + across * box[0], y + down * box[1], STARS.color, true);
  });
  pen.base = 0;
}

/** Until they are down again, the one in the hand is drawn from there, and not where the frame has them. */
export const isCarried = (pen: Pen, { inspectionId }: VisibleAgent) =>
  !!pen.frame.carried && inspectionId === pen.frame.carried.id;

/** Whoever the visitor carries, over everything, and under them the shadow where they would land. */
export function inHand(pen: Pen, look: CarriedLook) {
  const { agent } = look;
  const [x, y] = placeOf(pen, agent);
  const cols =
    (agent.vehicle ? SHADOW.wheels : SHADOW.foot)[pen.size]! +
    ((agent.people?.length ?? 1) - 1) * SHADOW.more[pen.size]!;
  const rows = pen.size ? 1 : 2;
  pen.flags = CellBit.bird | Flag.bare;
  pen.body = pen.standing = pen.followed = false;
  pen.glides = pen.gliding && GLIDES[gliderOf(agent)];
  pen.anchor = undefined;
  // Its first row is where they stand.
  const down = y + ((rows - 1) / 2) * pen.box[1];
  add(pen, `shadow${cols}/${rows}`, () => shadow(cols, rows), x, down, SHADE, SHADE, SHADE);
  pen.aloft = look;
  layOne(pen, agent);
  pen.aloft = undefined;
}

/** What light someone up in the air takes: `cols` wide, round at its ends. */
const shadow = (cols: number, rows: number): Stamp =>
  artStamp(
    ['.', "'"].slice(0, rows).map((end) => {
      const line = cols > 2 ? end + ':'.repeat(cols - 2) + end : end.repeat(cols);
      return [line, 'p'.repeat(cols)];
    }),
  );
