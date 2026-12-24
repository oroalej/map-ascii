/**
 * The light of a lamp over the water at night (wildlife/fishers.ts): a round of warm ripples under it,
 * packed and pale gold in the middle and thinner, darker and sparser further out, from where on the
 * map's own ripples catch what is left of it (life/config.ts `LANTERN`). Meters are east and north of
 * the lamp.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { between } from '../touch/ink';
import type { Pen } from '../touch/touches';
import { mixed, odd } from './net';

export const GLOW = {
  /** How far the warm ripples reach, m, and how many characters across and down at least. */
  reach: 3.9,
  least: [15, 9],
  /** Where they get thinner, and sparser, 0-1 of the way out; and the share left at the rim. */
  bright: 0.5,
  thin: 0.78,
  rim: 0.6,
  /** How often some of them change, 1/s, and how many drawings they go through. */
  beats: 1.4,
  turns: 6,
  /** How much of its size it has as the lamp just begins to burn, 0-1. */
  first: 0.35,
} as const;
/** The ripples from the lamp out to the rim, the lamp itself, and what both grow out of as it is lit. */
const WARM = [0xffdf8e, 0xffb63c, 0xe08c34] as const;
const LAMP = 0xfff6da,
  UNLIT = 0x8b8f92,
  DARK = 0x140c04;

/** The ripples in the light, at one of the `turns` they go through: some change from each to the next. */
export function glowArt(cols: number, rows: number, turn: number): Art {
  const at = (x: number, y: number): string => {
    // Two and two alike, as ripples run along; and each at its own time.
    const dice = (tag: number) => sample((x >> 1) * 8191 + y, 0, tag);
    const look = (turn + Math.floor(GLOW.turns * dice(505))) % GLOW.turns < GLOW.turns / 2 ? 0 : 1;
    const far = Math.hypot((2 * x) / cols, (2 * y) / rows) + 0.12 * (dice(506) - 0.5);
    const die = dice(507 + look);
    if (far < GLOW.bright) return die < 0.75 ? '=G' : '~G';
    if (far < GLOW.thin) return die < 0.5 ? '=a' : die < 0.85 ? '~a' : '-a';
    if (far > 1 || die > GLOW.rim) return '  ';
    return die < 0.6 * GLOW.rim ? '~c' : '-c';
  };
  return Array.from({ length: rows }, (_, row) => {
    const cells = Array.from({ length: cols }, (_, col) =>
      at(col - (cols - 1) / 2, row - (rows - 1) / 2),
    );
    return [cells.map((cell) => cell[0]).join(''), cells.map((cell) => cell[1]).join('')];
  });
}

/** The light on the ripples round the pen, `glow` 0-1 of it: it spreads as the lamp burns up. */
export function drawGlow({ art, wide, tall }: Pen, clock: number, glow: number) {
  const spread = between([GLOW.first, 1], glow);
  const across = (size: number, least: number) =>
    odd(spread * Math.max((2 * GLOW.reach) / size, least));
  const [cols, rows] = [across(wide, GLOW.least[0]), across(tall, GLOW.least[1])];
  const turn = Math.floor(clock * GLOW.beats) % GLOW.turns;
  const [near, middle, rim] = WARM.map((color) => mixed(DARK, color, glow));
  const drawing = {
    key: `glow${cols}x${rows}/${turn}`,
    art: () => glowArt(cols, rows, turn),
    // Between the last of them there is the river.
    bare: true,
  };
  art(drawing, 0, 0, [near!, middle, rim]);
}

/** The lamp itself, with its glow round it where there is room for that. */
export function drawLamp({ mark, wide }: Pen, glow: number) {
  const lit = (color: number) => mixed(UNLIT, color, glow);
  mark('*', 0, 0, lit(LAMP), true);
  if (wide > 0.8) return;
  mark('(', -1, 0, lit(WARM[0]), true);
  mark(')', 1, 0, lit(WARM[0]), true);
}
