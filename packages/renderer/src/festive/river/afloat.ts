/**
 * The candle that a visitor sets on the water, in a cup of leaves. Nobody else's floats there: what
 * light there is on the river is held in hands (banks.ts, boats.ts).
 */
import { ease, mix, type Ink, type Stage } from '../../scenes/stage';
import { AFLOAT, FLAME, floating, GOLD, ring, within } from './glim';
import type { Mirror } from './mirror';

/** How fast the river takes it, m/s: the procession goes up it, against that. */
export const DRIFTS = 0.35;

/** A candle that a visitor set out: where along the river and across it, when, and which one. */
export type Own = { x: number; y: number; from: number; own: number };
/** How long one burns, s, and takes to burn up and to go out; how far it shines, m. */
export const BURNS = 420;
const FADES = 1.2,
  SHINES = 5.5;
/** How far the brightest of that goes, across the screen and down it, m. */
const GLOWS = [3.6, 2.6] as const;
/** Its cup of leaves, by the character from the flame. */
const CUP = [[-2, 0, '('], [2, 0, ')'], [-1, -1, '.'], [0, -1, '-'], [1, -1, '.'], [-1, 1, "'"], [0, 1, '-'], [1, 1, "'"]] as const; // prettier-ignore
/** Rings run out from where it was let go, so many s apart, m a second, for so many s. */
const RINGS = 3,
  APART = 0.6,
  RUNS = 2.3,
  LASTS = 3.2;

const litOf = (age: number) => ease(-0.4, FADES, age) * (1 - ease(BURNS - FADES * 3, BURNS, age));
export function ownLight(stage: Stage, mirror: Mirror, { x, y, from }: Own) {
  const age = stage.time - from;
  // It flares up as it is lit.
  const flare = Math.max(0, 1 - age / 2.5);
  stage.glow(x, y, SHINES + 2 * flare, 0xff9a3a, (0.6 + 0.3 * flare) * litOf(age));
  mirror.shine(x, y, SHINES + 2 * flare, (1.7 + flare) * litOf(age), SHINES * 0.8 + flare);
}
export function ownCandle(stage: Stage, { x, y, from, own }: Own) {
  const age = stage.time - from;
  if (!stage.sees(x, y, 9)) return;
  for (let i = 0; i < RINGS; i++) {
    const at = age - i * APART;
    if (at > 0 && at < LASTS) ring(stage, x, y, 0.6 + at * RUNS, 1 - at / LASTS, 0xcfe8ff);
  }
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const lit = litOf(age);
  const on = floating(stage);
  // The water right round it is aglow, more than anywhere: so it is found again among all the others.
  const [across, down] = [Math.max(GLOWS[0], wide * 4.6), Math.max(GLOWS[1], tall * 2.2)];
  const beat = stage.beat(3, own * 0.31);
  for (let r = -Math.ceil(down / tall); r <= down / tall; r++)
    for (let c = -Math.ceil(across / wide); c <= across / wide; c++) {
      const out = Math.hypot((c * wide) / across, (r * tall) / down);
      if (out >= 1 || (out > 0.7 && stage.grain(col + c, row + r, 60 + beat) < 0.3)) continue;
      const near = (1 - out) * lit;
      stage.set(col + c, row + r, out < 0.62 ? '=' : '~', mix(0xe88a24, FLAME, near * 1.2), on);
    }
  const leaf: Ink = own & 1 ? 0x9be870 : 0xff9ccc;
  if (within(stage, 1.3)) {
    for (const [dx, dy, glyph] of CUP) stage.set(col + dx, row + dy, glyph, leaf, AFLOAT);
    for (const dx of [-1, 1]) stage.set(col + dx, row, '*', GOLD, AFLOAT);
  } else for (const [dx, glyph] of [[-1, '('], [1, ')']] as const) stage.set(col + dx, row, glyph, leaf, on); // prettier-ignore
  const lick = stage.dice(own, 900 + (stage.beat(5, own * 0.31) & 255));
  stage.set(col, row, '*', mix(0xffd070, 0xffffff, 0.4 + 0.6 * lick), on);
}
