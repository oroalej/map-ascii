/**
 * What a frog looks like from above, in single characters (touch/touches.ts `Pen`): a squat green
 * body between two folded hind legs, `{&&}`, and in front two golden eyes. It stands clear of the
 * ground's own characters, as everyone does (drawings/stamps.ts), so nobody takes it for a plant.
 */
import { ringPart, RINGS } from '../life/rings';
import { easeOut, faded } from '../touch/ink';
import type { Pen } from '../touch/touches';

/** Which way it faces: to the right, to the left, up or down the screen. */
export type Facing = 0 | 1 | 2 | 3;
/** Rows of characters and of what each is (`INKS`), and which row its body is in. */
type Art = { rows: readonly (readonly [string, string])[]; body: number };

const INKS = { l: 0xb8ee6c, d: 0x6fa348, e: 0xffd34d } as const;
/** Its own green, `p` in the drawings. */
export const GREENS = [0x8fdc4c, 0x74cf58, 0xabd840];
const THROAT = 0xf6f3d2,
  SOUND = 0x94b07c,
  RIPPLE = 0xc9e6ff,
  SHADOW = 0x46504c;

/** From how many meters a character it has less in it, and is two characters and no more. */
const SIZES = [0.45, 0.8];
/** For each of the sizes, one for each `Facing`. */
const SITS: readonly (readonly Art[])[] = [
  [
    { rows: [[' _ .', ' d d'], ['{&&:', 'lppe'], [' " \'', ' d d']], body: 1 },
    { rows: [['. _ ', 'd d '], [':&&}', 'eppl'], ['\' " ', 'd d ']], body: 1 },
    { rows: [["'..'", 'deed'], ['{&&}', 'lppl'], ['"  "', 'd  d']], body: 1 },
    { rows: [['_  _', 'd  d'], ['{&&}', 'lppl'], [",'',", 'deed']], body: 1 },
  ],
  [
    { rows: [['{&:', 'lpe']], body: 0 },
    { rows: [[':&}', 'epl']], body: 0 },
    { rows: [[' " ', ' e '], ['{&}', 'lpl']], body: 1 },
    { rows: [['{&}', 'lpl'], [' " ', ' e ']], body: 0 },
  ],
  [
    { rows: [['&:', 'pe']], body: 0 },
    { rows: [[':&', 'ep']], body: 0 },
    { rows: [['&:', 'pe']], body: 0 },
    { rows: [[':&', 'ep']], body: 0 },
  ],
]; // prettier-ignore
/** The same in the air, its hind legs stretched out behind it. */
const LEAPS: typeof SITS = [
  [
    { rows: [['>-&&:', 'dlppe']], body: 0 },
    { rows: [[':&&-<', 'eppld']], body: 0 },
    { rows: [['..', 'ee'], ['&&', 'pp'], ['||', 'll'], ['""', 'dd']], body: 1 },
    { rows: [['__', 'dd'], ['||', 'll'], ['&&', 'pp'], ["''", 'ee']], body: 2 },
  ],
  [
    { rows: [['>&:', 'dpe']], body: 0 },
    { rows: [[':&<', 'epd']], body: 0 },
    { rows: [['"', 'e'], ['&', 'p'], ['|', 'l']], body: 1 },
    { rows: [['|', 'l'], ['&', 'p'], ['"', 'e']], body: 1 },
  ],
  SITS[2]!,
]; // prettier-ignore
/** Its throat, a bubble before its eyes, half full and full: how far from its left and from its body. */
type Bubble = readonly [text: string, across: number, down: number];
const THROATS: readonly (readonly (readonly [half: Bubble, full: Bubble])[])[] = [
  [
    [[')', 4, 0], ['()', 4, 0]],
    [['(', -1, 0], ['()', -2, 0]],
    [['__', 1, -2], ['()', 1, -2]],
    [['--', 1, 2], ['()', 1, 2]],
  ],
  [
    [[')', 3, 0], [')', 3, 0]],
    [['(', -1, 0], ['(', -1, 0]],
    [['.', 1, -2], ['n', 1, -2]],
    [["'", 1, 2], ['u', 1, 2]],
  ],
  [
    [[')', 2, 0], [')', 2, 0]],
    [['(', -1, 0], ['(', -1, 0]],
    [[')', 2, 0], [')', 2, 0]],
    [['(', -1, 0], ['(', -1, 0]],
  ],
]; // prettier-ignore
/**
 * A croak: until when the throat is half full, full, and half full again, s; and the arcs that open
 * on either side, when each of the two starts, and how long it takes.
 */
const CROAK = { swells: 0.05, full: 0.2, falls: 0.27, arcs: [0.05, 0.14], opens: 0.3 } as const;
/** How high it leaps, in rows, for each of the sizes. */
const HIGH = [1.3, 0.9, 0.6];
/** How far the ring opens that it leaves where it goes in, characters, and for how long, s. */
export const RING = { water: 3.4, puddle: 2.2, seconds: 1.2, splash: 0.28 } as const;

const sizeOf = (wide: number) => SIZES.filter((from) => wide >= from).length;

/**
 * `out`, 0-1: how far it has come out of the grass or the water; first its eyes show, then all of it
 * dimly. `blinks`: its eyes are shut. `croaked`: how long ago it last began to call, s.
 */
export type FrogLook = {
  face: Facing;
  green: number;
  out: number;
  blinks: boolean;
  croaked: number;
};

function drawArt(
  { mark, tall, wide }: Pen,
  art: Art,
  [east, south]: readonly [number, number],
  lift: number,
  { green, out, blinks }: FrogLook,
): number {
  const left = east / wide - (art.rows[0]![0].length - 1) / 2;
  const down = south / tall - lift;
  art.rows.forEach(([text, inks], row) => {
    // A character of clear ground on either side of it.
    for (let i = -1; i <= text.length; i++) {
      const [glyph, ink] = [text[i] ?? ' ', inks[i] ?? ' '];
      const eye = ink === 'e';
      if (!eye && out < 0.4) continue;
      const color = ink === 'p' || ink === ' ' ? GREENS[green]! : INKS[ink as keyof typeof INKS];
      const step = (out < 0.75 ? 1 : 0) + (eye && blinks ? 2 : 0);
      mark(glyph, left + i, down + row - art.body, step ? faded(color, step) : color);
    }
  });
  return left;
}

/** One that sits so many meters east and south of the pen's place. */
export function drawSitting(pen: Pen, at: readonly [number, number], look: FrogLook) {
  const size = sizeOf(pen.wide);
  const art = SITS[size]![look.face]!;
  const left = drawArt(pen, art, at, 0, look);
  const { croaked } = look;
  if (croaked >= CROAK.arcs[1] + CROAK.opens || look.out < 1) return;
  const down = at[1] / pen.tall;
  if (croaked < CROAK.falls) {
    const full = croaked >= CROAK.swells && croaked < CROAK.full;
    const [text, across, below] = THROATS[size]![look.face]![+full]!;
    for (let i = 0; i < text.length; i++)
      pen.mark(text[i]!, left + across + i, down + below, THROAT);
  }
  const wide = art.rows[art.body]![0].length;
  // From further away there is room for one arc.
  for (let arc = 0; arc < (size > 1 ? 1 : 2); arc++) {
    const t = (croaked - CROAK.arcs[arc]!) / CROAK.opens;
    if (t < 0 || t >= 1) continue;
    // Clear of the throat.
    const far = 3 + Math.floor(t * (size > 1 ? 2 : 3));
    const color = faded(SOUND, arc + (t > 0.6 ? 1 : 0));
    pen.mark('(', left - far, down, color);
    pen.mark(')', left + wide - 1 + far, down, color);
  }
}

/** One in the air, `t` 0-1 of the way through its leap. */
export function drawLeaping(pen: Pen, at: readonly [number, number], t: number, look: FrogLook) {
  const size = sizeOf(pen.wide);
  const lift = HIGH[size]! * 4 * t * (1 - t);
  // What light it takes, once it is off the ground.
  if (lift > 0.5 && size < 2)
    for (const across of [-0.5, 0.5])
      pen.mark('.', at[0] / pen.wide + across, at[1] / pen.tall, SHADOW);
  drawArt(pen, LEAPS[size]![look.face]!, at, lift, look);
}

/** The ring where it went in, `age` seconds ago, as far as `reach` characters. */
export function drawRing(
  { mark, wide, tall }: Pen,
  [east, south]: readonly [number, number],
  age: number,
  reach: number,
) {
  const t = age / RING.seconds;
  if (t < 0 || t >= 1) return;
  const [across, down] = [east / wide, south / tall];
  const radius = 0.7 + (reach - 0.7) * easeOut(t, 1.5);
  const color = faded(RIPPLE, Math.floor(t * 3));
  const [cols, rows] = [Math.ceil(radius), Math.ceil(radius / RINGS.aspect)];
  for (let dy = -rows; dy <= rows; dy++)
    for (let dx = -cols; dx <= cols; dx++) {
      const part = ringPart(dx, dy, radius);
      if (part) mark(part, across + dx, down + dy, color);
    }
  if (age >= RING.splash) return;
  // A drop to either side, up and down again.
  const up = 1 + Math.sin((Math.PI * age) / RING.splash);
  for (const side of [-1, 1]) mark("'", across + side * (1 + 6 * age), down - up, RIPPLE);
}
