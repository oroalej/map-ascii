/**
 * How people walk: their body goes on evenly, and their hands and feet, each a character of its own,
 * swing past it to the px. A foot on the ground stays where it is while the body goes on over it, and
 * then swings ahead, together with the hand on the other side. Drawings that take turns can't do that:
 * a whole body that jumps by characters flickers.
 */
import { FIGURE_HEIGHT_M } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { artStamp, type Walks } from '../stamps';
import { wayOf } from './facing';
import { frames, type Gait, gaits, GONE, idOf, ownOf } from './known';
import { add, count, middleAt } from './list';
import type { Pen } from './pen';
import { STRIDE } from './sheet';

/**
 * For each of the `SIZES`, in widths of a character: how far ahead and back a foot goes, how far from
 * the middle it is, and the same of a hand. That is as far out as the shoulders are drawn, for whoever
 * heads to a side, up or down the screen, and on a slant.
 */
const LIMBS = [
  { foot: 2.3, stance: 0.8, hand: 2.2, reach: [1.64, 2.2, 1.55] },
  { foot: 2.1, stance: 0.6, hand: 1.7, reach: [1.64, 1.7, 1.4] },
  { foot: 1.8, stance: 0.5, hand: 0, reach: [0, 0, 0] },
] as const;
/** A child's are so much shorter. */
const CHILD = 0.88;
/** Closer than this a foot is all under their body, whoever heads as for `reach`: it isn't laid out. */
const UNDER = [1.5, 0.9, 0.8] as const;

export const GAIT = {
  /** How much of a stride a foot is on the ground, 0-1. */
  stands: 0.6,
  /** How soon somebody is in their stride, and out of it, s. */
  eases: 0.25,
  /** Slower than this they only sway, m/s. */
  least: 0.12,
  /** The longest stride of two steps, m: where characters are large, feet slide rather than take forever. */
  longest: 2.4,
} as const;

/** How far ahead a foot is at a time of its stride, 1 to -1: evenly back, and swung ahead again. */
export const footAt = (at: number) =>
  at < GAIT.stands
    ? 1 - (2 * at) / GAIT.stands
    : -Math.cos((Math.PI * (at - GAIT.stands)) / (1 - GAIT.stands));

/** How somebody walks right now, from how far they have come since the frame before; without a clock nobody does. */
export function gaitOf(pen: Pen, agent: VisibleAgent, child: boolean): Gait | undefined {
  const id = idOf(agent);
  const limbs = LIMBS[pen.size];
  if (id === undefined || !limbs || !pen.time) return undefined;
  const { lng, lat } = agent;
  let gait = gaits.get(id);
  if (!gait) gaits.set(id, (gait = { lng, lat, time: pen.time, at: 0, far: 0, frame: frames }));
  const passed = pen.time - gait.time;
  const away = gait.frame < frames - GONE || passed < 0;
  gait.frame = frames;
  // More of them can go by one id: a frame counts once.
  if (!passed) return gait;
  const gone = Math.hypot((lng - gait.lng) * pen.east, (lat - gait.lat) * pen.south) * pen.metersPerPx; // prettier-ignore
  [gait.lng, gait.lat, gait.time] = [lng, lat, pen.time];
  if (away) return gait;
  const stride = (2 * limbs.foot * pen.wide * (child ? CHILD : 1)) / GAIT.stands;
  const by = gone / Math.min(GAIT.longest, stride);
  // Nobody takes a whole stride in a frame: they were put there.
  if (by < 1) gait.at = (gait.at + by) % 1;
  const ease = passed / GAIT.eases;
  gait.far = gone > GAIT.least * passed ? Math.min(1, gait.far + ease) : Math.max(0, gait.far - ease); // prettier-ignore
  return gait;
}

/** A character of a limb, as `add` wants it. */
const part = (glyph: string, role: string) => ({
  key: `limb${glyph}${role}`,
  draw: () => artStamp([[glyph, role]]),
});
const HAND = part('o', 's');
/** By which eighth of a turn they head: the sole of a shoe is seen up or down the screen. */
const SHOES = [...'oouooono'].map((glyph) => part(glyph, 'w'));
/** The sleeve on the side the light is on, and on the other. */
const SLEEVES = [part('=', 'l'), part('=', 'd')] as const;

/** The hands, unless they are `busy`, and the feet of somebody whose body was just laid out: they go under it. */
export function limbs(
  pen: Pen,
  gait: Gait,
  who: number,
  paint: number,
  child: boolean,
  busy: boolean,
  /** Whether they stand up on a map that leans, as all but those on a stage do. */
  stands = true,
  /** For whoever is drawn as they stand on a stage that leans. */
  leans?: Walks['leans'],
) {
  // Whoever stands has them under their body.
  if (!gait.far) return;
  const { foot, stance, hand, reach } = LIMBS[pen.size]!;
  const small = child ? CHILD : 1,
    unit = pen.box[0] * small;
  const way = (((leans ? leans.way : wayOf(pen, 8) + pen.aside + pen.spin) % 8) + 8) % 8;
  const [cos, sin] = [Math.cos((way * Math.PI) / 4), Math.sin((way * Math.PI) / 4)];
  // Only to a side is there room for a sleeve between the body and a hand.
  const level = !(way % 4);
  const heads = level ? 0 : way & 1 ? 2 : 1;
  const out = reach[heads] / small;
  const swings = hand * (way & 1 ? 0.85 : 1);
  const { far } = gait,
    at = gait.at + ownOf(who, 30),
    { flags } = pen;
  // The rest of a group keep whole characters away from the first, so it is by where their body is.
  const body = count - 1;
  const x = middleAt(body * STRIDE, 0) * pen.box[0] - pen.offset[0]!,
    y = middleAt(body * STRIDE, 1) * pen.box[1] - pen.offset[1]!;
  // On a map that leans a foot is on the ground, and a hand beside their shoulders (stand/people.ts).
  const stand = stands ? pen.stand : undefined;
  const up = FIGURE_HEIGHT_M[child ? 'child' : 'adult'];
  // On a stage that leans their shoulders are so far from their feet.
  const [over, down] = leans ? leans.head : [0, 0];
  const put = ({ key, draw }: ReturnType<typeof part>, ahead: number, aside: number, high = 0) => {
    pen.form = stand?.limbForm(pen, high);
    add(pen, key, draw, x + (high && over * pen.box[0]) + (cos * ahead - sin * aside) * unit, y + (high && down * pen.box[1]) + (sin * ahead + cos * aside) * unit, paint, paint, paint); // prettier-ignore
  };
  pen.limbOf = body;
  pen.flags |= Flag.bare;
  for (let side = -1; side <= 1; side += 2) {
    const step = footAt((at + (side > 0 ? 0.5 : 0)) % 1) * far * foot;
    if (Math.abs(step) * small > UNDER[heads]) put(SHOES[way]!, step, side * stance);
    if (busy || !hand) continue;
    // It goes with the foot on the other side; their shoulders are drawn a little behind their head.
    const swing = side * Math.cos(2 * Math.PI * at) * far * swings - (level ? 0.2 : 0);
    put(HAND, swing, side * out, up);
    // Whoever stands up has arms.
    if (level && !stand && !leans && Math.abs(swing) > 1.5) put(SLEEVES[+(side * cos > 0)]!, swing - Math.sign(swing), side * out); // prettier-ignore
  }
  pen.limbOf = -1;
  pen.flags = flags;
}
