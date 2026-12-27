/**
 * Whoever stands in an event's crowd, marches in it or sits in its boats. One looks down on their head
 * between their shoulders, as on a flat map, and their body goes back from there to their feet. It is
 * as with everybody else on the map (drawings/stand/people.ts).
 */
import type { Art } from '../../drawings/stamps';
import { glides } from '../../scenes/people';
import { mix, On, scaleOf, type Ink, type Stage } from '../../scenes/stage';
import { ROOMY } from '../parade/ranks';
import type { Relief } from './relief';

export type Arms = 'down' | 'left' | 'right' | 'up' | 'out';
export type Figure = {
  coat: Ink;
  /** Without it their coat goes down to the ground, as a robe does, or nobody sees that far down. */
  legs?: Ink;
  hair: Ink;
  /** What is on their head: a cap, a shako, a band. */
  hat?: Ink | undefined;
  arms?: Arms;
  /** What their hands and sleeves are like, if not as the coat. */
  sleeves?: Ink;
  /** One character broad however near one is. */
  slim?: boolean;
  /** Pressed against others: the dark of those beside them shows between their heads. */
  pressed?: boolean;
  on?: number;
  /**
   * Who is on their way there, and to where on the stage, m: the map draws them between its characters,
   * with all that is held over them, as it does everybody else who walks (scenes/walkers.ts).
   */
  goes?: readonly [who: string, x: number, y: number] | undefined;
  /** Which way they head, radians clockwise from facing right, for whoever has room for their shoulders that way. */
  heads?: number;
  /** Their hands and feet swing as they go there. */
  strides?: boolean;
};
export const SKIN: Ink = 0xe69e70;
/** How tall people are, m. */
const TALL = 1.65;

/** Where the head of whoever was drawn last is, from their foot, and which way what is over it is seen. */
export type Head = {
  across: number;
  down: number;
  x: number;
  y: number;
  high: number;
  goes: Figure['goes'];
};
const head: Head = { across: 0, down: 0, x: 0, y: -1, high: 0, goes: undefined };
/** Where each of the characters is that the map draws of somebody, and which of their colors it has. */
const parts: [across: number, down: number, glyph: string, role: string][] = [];

const BESIDE = [1, 0] as const;
/** Where from their head their shoulder is that is farther down the screen or to the right; the other is across from it. */
function shouldersOf({ wide }: Stage, heads?: number): readonly [across: number, down: number] {
  if (heads === undefined || wide > ROOMY) return BESIDE;
  const [across, down] = [Math.round(-Math.sin(heads)), Math.round(Math.cos(heads))];
  return down < 0 || (!down && across < 0) ? [-across, -down] : [across, down];
}

/** Draws somebody over the foot (`Relief.stand`), from `base` m up. The answer is the same object each time. */
export function figure(relief: Relief, who: Figure, base = 0, tall = TALL): Head {
  const { coat, legs, hair, hat, arms = 'down', sleeves = coat, on = 0 } = who;
  const goes = who.goes && relief.stage.walkers?.takes ? who.goes : undefined;
  if (goes) parts.length = 0;
  // What is in front of them already is over them.
  const put = (
    across: number,
    down: number,
    high: number,
    glyph: string,
    ink: Ink,
    role: string,
  ) => {
    // prettier-ignore
    if (!goes) relief.put(across, down, high, glyph, ink, on);
    else if (!relief.hides(across, down, high)) parts.push([across, down, glyph, role]);
  };
  const [bare, hatted] = [sleeves === SKIN ? 's' : sleeves === coat ? '' : 'h', hat !== undefined && hat !== hair ? 'h' : 'c']; // prettier-ignore
  const top = base + tall;
  const [c0, r0] = base ? [relief.look(base).dc, relief.dr] : [0, 0];
  relief.look(top);
  const [dc, dr] = [relief.dc - c0, relief.dr - r0];
  const broad = !who.slim && scaleOf(relief.stage) <= 2;
  const aside = Math.abs(dc) > Math.abs(dr);
  Object.assign(head, { across: c0 + dc, down: r0 + dr, high: top, goes });
  [head.x, head.y] = !(dc || dr) ? [0, -1] : aside ? [Math.sign(dc), 0] : [0, Math.sign(dr)];
  const shade = mix(coat, 0, 0.3),
    lit = mix(coat, 0xffffff, 0.12);
  // A head between two shoulders, and under those the rest of them.
  const { across, down } = head;
  const steps = Math.max(Math.abs(dc), Math.abs(dr));
  for (let up = 0; up < steps; up++) {
    const share = up / steps;
    const [c, r] = [c0 + Math.round(dc * share), r0 + Math.round(dr * share)];
    if (legs !== undefined && share < 0.45)
      put(c, r, base + tall * share, aside ? '-' : '|', mix(legs, 0, 0.3), 'u');
    else put(c, r, base + tall * share, '8', broad ? mix(coat, 0, 0.45) : shade, 'd');
  }
  put(across, down, top, '@', hat ?? hair, hatted);
  if (!broad) return went(relief, who);
  const hand = (side: number, row: number, high: number, glyph: string) =>
    put(across + side, down + row, high, glyph, sleeves, bare || (side < 0 ? 'l' : 'd'));
  const [left, right] = [arms === 'left' || arms === 'up', arms === 'right' || arms === 'up'];
  // In a crowd nobody has room for their arms beside their shoulders.
  const [beside, above] = shouldersOf(relief.stage, who.heads);
  if (beside && above) {
    // On a slant their back is as broad as from any other side.
    put(across - 1, down, top - 0.3, '8', lit, 'l');
    put(across + 1, down, top - 0.3, '8', shade, 'd');
  }
  if (left && who.pressed) hand(-1, 0, top - 0.3, '\\');
  else put(across - beside, down - above, top - 0.3, '8', lit, 'l');
  if (right && who.pressed) hand(1, 0, top - 0.3, '/');
  else put(across + beside, down + above, top - 0.3, '8', shade, 'd');
  if (who.pressed) return went(relief, who);
  // A raised arm goes on from the shoulder, ahead of them.
  const ahead = head.y || -1;
  if (left) hand(-1, ahead, top - 0.2, ahead < 0 ? '\\' : '/');
  if (right) hand(1, ahead, top - 0.2, ahead < 0 ? '/' : '\\');
  if (arms === 'out') for (const side of [-2, 2]) hand(side, 0, top - 0.5, '-');
  return went(relief, who);
}

/** The one drawn last, once the map has got them if they are on their way. */
function went(
  relief: Relief,
  { coat, legs = coat, hair, arms, heads = 0, strides, on = 0 }: Figure,
): Head {
  const { goes } = head;
  if (!goes || !parts.length) return head;
  // Their feet are in the middle of the drawing.
  const [c, r] = [0, 1].map((i) => Math.max(...parts.map((part) => Math.abs(part[i] as number)))) as [number, number]; // prettier-ignore
  const rows = Array.from({ length: 2 * r + 1 }, () => [0, 1].map(() => Array<string>(2 * c + 1).fill(' '))); // prettier-ignore
  for (const [across, down, glyph, role] of parts) {
    const [glyphs, roles] = rows[down + r]!;
    [glyphs![across + c], roles![across + c]] = [glyph, role];
  }
  const drawing: Art = rows.map(([glyphs, roles]) => [glyphs!.join(''), roles!.join('')]);
  const [who, x, y] = goes;
  const { across, down } = head;
  const walks = strides && {
    busy: !!arms && arms !== 'down',
    leans: { way: Math.round((heads * 4) / Math.PI), head: [across, down] as const },
  };
  glides(relief.stage, who, x, y, drawing, { paint: coat, accent: mix(legs, 0, 0.12), crown: hair }, on, down, walks || undefined); // prettier-ignore
  return head;
}

/**
 * Puts what the one drawn last holds overhead, so many m up, and to one side of them: never lower
 * than right over their head, or at the end of their arm, ahead of their shoulder.
 */
export function overhead(
  relief: Relief,
  { across, down, x, y, high, goes }: Head,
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
  // What is at one side of whoever leans to the other would cover their face.
  const out = x * side < 0 ? 0 : x * steps;
  const ahead = side && !y ? -1 : y * steps;
  hold(relief, goes, across + out + side, down + ahead, high + more, glyph, ink, on);
}

/** Puts a character of what somebody holds, who may be on their way with it. */
export function hold(
  relief: Relief,
  goes: Head['goes'],
  across: number,
  down: number,
  high: number,
  glyph: string,
  ink: Ink,
  on = 0,
) {
  const { stage } = relief;
  if (goes && glyph !== ' ') {
    if (relief.hides(across, down, high)) return;
    const [who, x, y] = goes;
    const drawing: Art = [[glyph, on & On.lit ? 'G' : 'p']];
    if (glides(stage, `${who}/${high.toFixed(1)}`, x + across * stage.wide, y + down * stage.tall, drawing, { paint: ink }, on)) return; // prettier-ignore
  }
  relief.put(across, down, high, glyph, ink, on);
}
