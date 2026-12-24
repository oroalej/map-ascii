/** The light on the river: how much of it is lit, and the colors of it. */
import { dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';

export const GOLD: Ink = 0xffc233,
  WARM: Ink = 0xffa030,
  FLAME: Ink = 0xfff0b8,
  EMBER: Ink = 0x8a3c14,
  WHITE: Ink = 0xfffaf0;
/** The bands round the heads of those who pull and paddle. */
export const BANDS: readonly Ink[] = [0xff5a48, 0xffd84a, 0x5cb8ff, 0x7fe08a, 0xffffff];
/** What floats and shines is drawn on water only: whoever goes under a bridge is under it. */
export const AFLOAT = On.water | On.lit;
/** From where on a character is broader, m, than most that shines there: then all is but a light. */
const HIGH = 2.6;
export const isHigh = ({ wide }: Pick<Stage, 'wide'>) => wide > HIGH;
/** From up there many of the river's characters are its banks' as well: lights show on those too. */
export const floating = (stage: Stage) =>
  isHigh(stage) ? AFLOAT | On.land | On.roofs | On.over : AFLOAT;

/** From when on lamps are lit though the sun is up, and when all are, minutes past midnight. */
const LAMPS = [16.4 * 60, 17.7 * 60] as const;
/** The least of them that burn, whatever the hour: candles are lit all the way. */
const LEAST = 0.3;
/** How much of what can shine on the river does, 0-1. */
export const glimOf = ({ night, minutes }: Pick<FestiveFrame, 'night' | 'minutes'>) =>
  LEAST + (1 - LEAST) * Math.max(ease(0.1, 0.75, night), minutes > 12 * 60 ? ease(...LAMPS, minutes) : 0); // prettier-ignore

/** Whether a character on the ground is no broader than so many m from here. */
export const within = ({ wide }: Pick<Stage, 'wide'>, most: number) => wide <= most;

/** A ring on the water, `out` m wide by now: a stroke wherever it passes, broken as it fades. */
export function ring(
  stage: Stage,
  x: number,
  y: number,
  out: number,
  left: number,
  ink: Ink,
  on = AFLOAT,
) {
  if (left <= 0 || !stage.sees(x, y, out)) return;
  const { wide, tall } = stage;
  const count = Math.ceil((2 * Math.PI * out) / Math.min(wide, tall));
  let last = -1;
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * 2 * Math.PI;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [col, row] = [Math.floor((x + cos * out) / wide), Math.floor((y + sin * out) / tall)];
    const here = row * stage.cols + col;
    if (here === last || stage.grain(col, row, 73) > left * 1.4) continue;
    last = here;
    const glyph = Math.abs(sin) > 0.72 ? '~' : Math.abs(sin) > 0.4 ? (cos * sin > 0 ? '/' : '\\') : cos > 0 ? ')' : '('; // prettier-ignore
    stage.set(col, row, glyph, dimmed(ink, 0.55 * (1 - left)), on);
  }
}

/** One of a line of bulbs that light up one after the other, the `n`th of them; and none by day. */
export function bulb(stage: Stage, x: number, y: number, n: number, glim: number, on: number) {
  const lit = glim > 0.45;
  // Two of three burn at a time, and the gap runs along.
  if (lit && (((n - stage.beat(1.6)) % 3) + 3) % 3 === 0)
    return stage.mark(x, y, '.', 0xb06a20, on);
  stage.mark(x, y, lit ? '*' : 'o', lit ? mix(GOLD, FLAME, glim) : 0xd8a040, on);
}
