/**
 * The candle that a visitor sets on the water, in a cup of leaves. Nobody else's floats there: what
 * light there is on the river is held in hands (banks.ts, boats.ts).
 */
import { ease, mix, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveWeather } from '../weather';
import { AFLOAT, FLAME, floating, GOLD, ring, within } from './glim';
import type { Mirror } from './mirror';

/** How fast the river takes it, m/s: the procession goes up it, against that. */
export const DRIFTS = 0.35;

/**
 * A candle that a visitor set out: where along the river and across it, when, and which one; and since
 * when the rain or the wind has it out.
 */
export type Own = { x: number; y: number; from: number; own: number; out?: number | undefined };
/** How long one burns, s, and takes to burn up and to go out; how far it shines, m. */
export const BURNS = 420;
const FADES = 1.2,
  SHINES = 5.5;
/** How many s of a storm put one out, at least and at most; the rain alone takes so many times as long. */
const DROWNS = [14, 30] as const,
  LONGER = 5;
/** How long its smoke rises, and its cup of leaves drifts on, s. */
export const SMOKES = 9;
/** How many s of storm a candle is good for, and how many of those a second of this weather is. */
export const goodFor = (stage: { dice(n: number, tag: number): number }, own: number) =>
  DROWNS[0] + (DROWNS[1] - DROWNS[0]) * stage.dice(own, 131);
export const wearOf = ({ cover, gale }: FestiveWeather) => Math.max(gale, cover / LONGER);
/** How far the brightest of that goes, across the screen and down it, m. */
const GLOWS = [3.6, 2.6] as const;
/** Its cup of leaves, by the character from the flame. */
const CUP = [[-2, 0, '('], [2, 0, ')'], [-1, -1, '.'], [0, -1, '-'], [1, -1, '.'], [-1, 1, "'"], [0, 1, '-'], [1, 1, "'"]] as const; // prettier-ignore
/** Rings run out from where it was let go, so many s apart, m a second, for so many s. */
const RINGS = 3,
  APART = 0.6,
  RUNS = 2.3,
  LASTS = 3.2;

const burnt = (age: number) => ease(-0.4, FADES, age) * (1 - ease(BURNS - FADES * 3, BURNS, age));
/** How much of it burns: in the rain and the wind it ducks and stands up again, slowly enough to be a flame. */
function litOf(stage: Stage, { from, own, out }: Own, { cover, gale }: FestiveWeather) {
  if (out !== undefined) return 0;
  const lit = burnt(stage.time - from);
  if (!cover) return lit;
  return lit * (1 - (0.25 + 0.3 * gale) * cover * stage.dice(own, 700 + (stage.beat(2.5, own * 0.31) & 127))); // prettier-ignore
}
export function ownLight(stage: Stage, mirror: Mirror, one: Own, weather: FestiveWeather) {
  const { x, y, from } = one;
  const age = stage.time - from;
  const lit = litOf(stage, one, weather);
  if (!lit) return;
  // It flares up as it is lit.
  const flare = Math.max(0, 1 - age / 2.5);
  stage.glow(x, y, SHINES + 2 * flare, 0xff9a3a, (0.6 + 0.3 * flare) * lit);
  mirror.shine(x, y, SHINES + 2 * flare, (1.7 + flare) * lit, SHINES * 0.8 + flare);
}
export function ownCandle(stage: Stage, one: Own, weather: FestiveWeather) {
  const { x, y, from, own, out } = one;
  const age = stage.time - from;
  if (!stage.sees(x, y, 9)) return;
  for (let i = 0; i < RINGS; i++) {
    const at = age - i * APART;
    if (at > 0 && at < LASTS) ring(stage, x, y, 0.6 + at * RUNS, 1 - at / LASTS, 0xcfe8ff);
  }
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const lit = litOf(stage, one, weather);
  const on = floating(stage);
  // The water right round it is aglow, more than anywhere: so it is found again among all the others.
  const [across, down] = [Math.max(GLOWS[0], wide * 4.6), Math.max(GLOWS[1], tall * 2.2)];
  const beat = stage.beat(3, own * 0.31);
  if (out === undefined)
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
  if (out !== undefined) return smoulders(stage, one, stage.time - out);
  const lick = stage.dice(own, 900 + (stage.beat(5, own * 0.31) & 255));
  stage.set(col, row, '*', mix(0xffd070, 0xffffff, 0.4 + 0.6 * lick), on);
}

/** It has gone out: a wick, and a wisp of smoke that rises from it for a while. */
function smoulders(stage: Stage, { x, y, own }: Own, age: number) {
  stage.mark(x, y, '.', 0xd0a080, floating(stage));
  for (let k = 0; k < 5; k++) {
    const old = age - k * 0.7;
    if (old < 0 || old > 4 || age > SMOKES - 2) continue;
    const ink = mix(0xd8dce4, 0x3a4048, old / 4);
    stage.mark(x + stage.wide * (old * 0.9 + 0.8 * Math.sin(old * 2 + own)), y - stage.tall * (0.6 + old * 0.7), old < 1.6 ? '~' : old < 3 ? '-' : '.', ink, floating(stage)); // prettier-ignore
  }
}
