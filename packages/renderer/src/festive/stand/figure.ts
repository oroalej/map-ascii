/**
 * Whoever stands in an event's crowd, marches in it or sits in its boats: a head over a pair of
 * shoulders and a pair of legs, along the line from their feet to the top of their head, which goes up
 * the screen, down it or across. Straight below the eye they are what they are on a flat map.
 */
import { mix, scaleOf, type Ink } from '../../scenes/stage';
import type { Relief } from './relief';

export type Arms = 'down' | 'left' | 'right' | 'up' | 'out';
export type Figure = {
  coat: Ink;
  /** Without it their coat goes down to the ground, as a robe does, or nobody sees that far down. */
  legs?: Ink;
  /** What their head is from behind, and their face; without one it is always `hair`. */
  hair: Ink;
  face?: Ink | undefined;
  /** What is on their head: a cap, a shako, a band. */
  hat?: readonly [glyph: string, ink: Ink] | undefined;
  arms?: Arms;
  /** What their hands and sleeves are like, if not as the coat. */
  sleeves?: Ink;
  /** One character broad however near one is. */
  slim?: boolean;
  /** Pressed against others: the dark of those beside them shows between their heads. */
  pressed?: boolean;
  on?: number;
  /** Which of their feet is ahead as they walk; both together if not told. */
  step?: number;
};
export const SKIN: Ink = 0xe69e70;
/** How tall people are, m. */
export const TALL = 1.65;

/** The same line for whoever is seen head down, at the bottom of the screen. */
const DOWN: Readonly<Record<string, string>> = { '/': '\\', '\\': '/', '^': 'v', v: '^', A: 'V' };

/** Where the head of whoever was drawn last is, from their foot, and which way is up there. */
export type Head = { across: number; down: number; x: number; y: number; high: number };
const head: Head = { across: 0, down: 0, x: 0, y: -1, high: 0 };

/** Draws somebody over the foot (`Relief.stand`), from `base` m up. The answer is the same object each time. */
export function figure(relief: Relief, who: Figure, base = 0, tall = TALL): Head {
  const { coat, legs, hair, face, hat, arms = 'down', sleeves = coat, on = 0 } = who;
  const top = base + tall;
  const [c0, r0] = base ? [relief.look(base).dc, relief.dr] : [0, 0];
  relief.look(top);
  const [dc, dr] = [relief.dc - c0, relief.dr - r0];
  const [across, down] = [Math.abs(dc), Math.abs(dr)];
  /** Further aslant than this, one row of them would no longer touch the next. */
  const upright = 1.4 * down >= across;
  const far = upright ? down : across;
  const broad = !who.slim && scaleOf(relief.stage) <= 2;
  Object.assign(head, { across: c0 + dc, down: r0 + dr, high: top });
  [head.x, head.y] = far ? (upright ? [0, Math.sign(dr)] : [Math.sign(dc), 0]) : [0, -1];
  const shade = mix(coat, 0, 0.3),
    lit = mix(coat, 0xffffff, 0.12);
  if (!far) {
    // From straight above: a head between two shoulders.
    relief.put(c0, r0, top, '@', hat ? hat[1] : hair, on);
    if (!broad) return head;
    const [left, right] = [arms === 'left' || arms === 'up', arms === 'right' || arms === 'up'];
    relief.put(c0 - 1, r0, top - 0.3, left ? '\\' : '#', left ? sleeves : lit, on);
    relief.put(c0 + 1, r0, top - 0.3, right ? '/' : '#', right ? sleeves : shade, on);
    return head;
  }
  const flips = upright && dr > 0;
  /** So many steps up from their feet, and so many characters across. */
  const put = (up: number, side: number, glyph: string, ink: Ink) => {
    const share = up / far;
    const [c, r] = upright
      ? [c0 + Math.round(dc * share) + side, r0 + Math.sign(dr) * up]
      : [c0 + Math.sign(dc) * up, r0 + Math.round(dr * share) + side];
    const seen = flips ? (DOWN[glyph] ?? glyph) : glyph;
    relief.put(c, r, base + tall * Math.min(1, share), seen, ink, on);
  };
  // Up close there is room for a hat over their face.
  const heads = hat && far > 2 ? 2 : 1,
    chin = far + 1 - heads;
  const least = legs === undefined || chin < 2 ? 0 : Math.max(1, Math.round(chin * 0.45));
  for (let up = 0; up < chin; up++) {
    const shoulders = up === chin - 1;
    if (up < least) {
      const leg = mix(legs!, 0, 0.12);
      if (!upright) put(up, 0, '=', leg);
      else if (!broad) put(up, 0, '|/\\'[who.step ?? 0]!, leg);
      else {
        put(up, -1, who.step === 1 && !up ? '/' : '|', leg);
        put(up, 1, who.step === 2 && !up ? '\\' : '|', leg);
      }
      continue;
    }
    // Whoever lies across the screen is a chest and what is under it, but for the heads and shoulders of a crowd.
    if (who.pressed && !upright && !shoulders) continue;
    put(up, 0, upright || shoulders ? '#' : '=', upright || shoulders ? coat : shade);
    if (!broad || !upright || !shoulders) continue;
    if (who.pressed) for (const side of [-2, 2]) put(up, side, '#', mix(coat, 0, 0.55));
    if (arms !== 'left' && arms !== 'up') put(up, -1, arms === 'out' ? '-' : '/', arms === 'out' ? sleeves : lit); // prettier-ignore
    if (arms !== 'right' && arms !== 'up') put(up, 1, arms === 'out' ? '-' : '\\', arms === 'out' ? sleeves : shade); // prettier-ignore
  }
  put(chin, 0, '@', face ?? (hat && heads === 1 ? hat[1] : hair));
  if (heads > 1) put(far, 0, hat![0], hat![1]);
  if (broad || !upright) {
    const arm = upright ? ['\\', '/'] : ['-', '-'];
    if (arms === 'left' || arms === 'up') put(chin, -1, arm[0]!, sleeves);
    if (arms === 'right' || arms === 'up') put(chin, 1, arm[1]!, sleeves);
  }
  return head;
}

/**
 * Puts what the one drawn last holds overhead, so many m up, and to one side of them: never lower
 * than right over their head, where there is room for a character between.
 */
export function overhead(
  relief: Relief,
  { across, down, x, y, high }: Head,
  more: number,
  side: number,
  glyph: string,
  ink: Ink,
  on = 0,
  /** So many characters over their head at least. */
  least = 1,
) {
  relief.look(high + more);
  const steps = Math.max(least, Math.abs(relief.dc - across), Math.abs(relief.dr - down));
  relief.put(across + (x ? x * steps : side), down + (x ? side : y * steps), high + more, glyph, ink, on); // prettier-ignore
}
