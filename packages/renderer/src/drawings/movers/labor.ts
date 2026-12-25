/**
 * Who works on the street: their tools, and what they throw.
 */
import { WORKS } from '../../characters';
import { CellBit } from '../../life/config';
import { sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { Flag } from '../../shaders/drawings/agents';
import { between, BUCKET, CREW, TOSS, WORK } from '../works';
import { pxOf } from './facing';
import { ownOf } from './known';
import type { Pen } from './pen';
import { mark } from './stamp';

/** What somebody does with their hands: whose tool they hold, or a bag. */
export type Held = Partial<Pick<VisibleAgent, 'worked' | 'throws' | 'flap'>> & {
  work?: Exclude<keyof typeof WORK, 'carry'> | undefined;
  carries?: keyof typeof WORK | undefined;
};

/** How high up people hold their tools, m. */
const HANDS = 0.9;

/** A line that way. */
const LEAN = '-\\|/';

/**
 * Turns whoever works on the street to what they do just now, and returns what draws the tool in
 * their hands over them, in the same characters.
 */
export function labor(
  pen: Pen,
  { work, carries, worked, throws, flap }: Held,
  who: number,
  x: number,
  y: number,
  crew: boolean,
) {
  const { box, fx, fy, metersPerPx, size, time } = pen;
  const { rate, pose, does, strays = 0, flies, once } = WORK[work ?? carries!];
  const steps = does.length;
  const strokes = !work
    ? 0
    : once && worked !== undefined
      ? Math.min(worked * rate, steps - 1) / steps
      : (worked ?? (time * rate) / steps + (time && ownOf(who, 20) * 97));
  const stroke = Math.floor(strokes),
    at = (strokes - stroke) * steps;
  const way = Math.atan2(fy, fx);
  /** How far they swing round, rad: an eighth of a turn a step, or half the way to where they throw. */
  let swing = Math.PI / 4,
    far = 0;
  if (throws) {
    const [tx, ty] = pxOf(pen, ...throws.to);
    far = Math.hypot(tx - x, ty - y);
    const by = (Math.atan2(ty - y, tx - x) - way) / (2 * Math.PI);
    swing = Math.PI * (by - Math.round(by));
  }
  // Each stroke goes a little to one side of the last, as they reach out for it.
  const stray = (of: number) => strays * (2 * sample(who, of, 21) - 1);
  const strayed = strays && stray(stroke - 1) + (stray(stroke) - stray(stroke - 1)) * Math.min(1, at); // prettier-ignore
  const by = between(does, at, 0) * swing + strayed;
  // Whoever carries a tool has it beside them. A bag that one of a crew takes from somebody stays on
  // the side it is on, where both are single characters.
  const side = size > 2 && crew && (work === 'load' || carries === 'carry') ? -1 : 1;
  const to = way + side * (work ? by : 1.9);
  const [dx, dy] = [Math.cos(to), Math.sin(to)];
  const eighths = (of: number) => Math.round((of * 4) / Math.PI);
  if (pose && work) pen.aside = eighths(to) - eighths(way);
  /** A character that way, px; whoever is a single one has one more for what they hold. */
  const one = 1 / Math.max(Math.abs(dx) / box[0], Math.abs(dy) / box[1]);
  const reach = work ? between(does, at, 1) / metersPerPx : 0;
  // From afar a jackhammer shakes less than one can see, so it does a little more.
  const long =
    (size > 2 ? one : Math.max((work ? 1.1 : 1.6) * one, reach)) +
    (work === 'drill' && at >= 1 ? 0.2 * one : 0);
  // They move by themselves, whatever character of theirs they are next to.
  const put = (glyph: string, px: number, color: number, more = 0) => {
    const theirs = pen.anchor;
    pen.anchor = undefined;
    mark(pen, glyph, x + dx * px + more * box[0], y + dy * px, color, !pose);
    pen.anchor = theirs;
  };
  const line = LEAN[eighths(to) & 3]!;
  return () => {
    if (size > 3 && pose) return;
    const before = pen.flags;
    pen.nearer = 9;
    pen.base += HANDS;
    const [, , shown, color = CREW.steel, water = []] = does[Math.floor(at)]!;
    if (work && shown && !once)
      for (let px = long - one; px > (pose ? 1.2 : 1.5) * one; px -= one) put(line, px, CREW.steel);
    // A sign that turns shows its edge.
    const end = !pose && worked !== undefined && worked < 0.6 ? line : shown;
    const clod =
      throws?.what === 'gravel' ? (['o', WORKS.gravel] as const) : (['%', color] as const);
    [...end].slice(0, size > 1 ? 1 : 2).forEach(
      (glyph, i) =>
          glyph === '%'
            ? put(clod[0], long, clod[1])
            : put(glyph === 'T' ? LEAN[(eighths(to) + 2) & 3]! : glyph, long, color, dx < 0 ? -i : i), // prettier-ignore
    );
    if (flies && throws && size < 3 && at >= flies[0] && at < flies[1]) {
      const share = (at - flies[0]) / (flies[1] - flies[0]);
      put(clod[0], long + Math.max(0, far - long) * share, throws.what === 'gravel' ? WORKS.gravel : WORKS.soil); // prettier-ignore
    }
    // Chips of the street fly off it.
    if (work === 'drill' && size < 2 && time && !flap)
      for (const i of [0, 1]) {
        const age = strokes / 2.5 + i / 2,
          aside = 2 * Math.PI * sample(who, Math.floor(age) + i * 7, 22);
        const off = (0.3 + 0.6 * (age % 1)) / metersPerPx;
        const theirs = pen.anchor;
        pen.anchor = undefined;
        mark(pen, age % 1 < 0.5 ? "'" : '.', x + dx * long + Math.cos(aside) * off, y + dy * long + Math.sin(aside) * off, WORKS.soil); // prettier-ignore
        pen.anchor = theirs;
      }
    const flown = work === 'load' ? ((worked ?? 0) - TOSS.from) / TOSS.lasts : 0;
    if (flown > 0 && flown < 1) {
      // From clear of whoever throws it.
      const clear = 1.1 / Math.max(Math.abs(fx) / box[0], Math.abs(fy) / box[1]),
        far = Math.max(TOSS.ahead, clear) + TOSS.far * flown,
        up = TOSS.high * Math.sin(Math.PI * flown) * box[1],
        theirs = pen.anchor;
      pen.anchor = undefined;
      mark(pen, '&', x + fx * far, y + fy * far - up, CREW.bag);
      pen.anchor = theirs;
    }
    pen.nearer = 0;
    pen.base -= HANDS;
    pen.flags = CellBit.bird | (before & Flag.held);
    // A character to its side.
    const next = 1 / Math.max(Math.abs(dy) / box[0], Math.abs(dx) / box[1]);
    for (const [far, drops] of water)
      [...drops].forEach((drop, i) => {
        const out = i - (drops.length - 1) / 2;
        if (out && size > 2) return;
        // Its middle is ahead of its ends.
        const on = Math.max(long + one, (far - Math.abs(out) * 0.2) / metersPerPx),
          theirs = pen.anchor;
        pen.anchor = undefined;
        mark(pen, drop, x + dx * on - dy * out * next, y + dy * on + dx * out * next, BUCKET.water);
        pen.anchor = theirs;
      });
    pen.flags = before;
  };
}
