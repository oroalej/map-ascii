/**
 * What floats and shines along the whole river while the procession is on it: candles in cups of
 * leaves that go down it in clusters, petals and wreaths round the barge, and strings of lights and
 * flags with lamps on both its banks.
 */
import { clamp, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { Course } from './course';
import { AFLOAT, bulb, FLAME, floating, GOLD, isHigh, ring, WHITE, within } from './glim';
import type { Mirror } from './mirror';

/** How fast the river takes what floats on it, m/s: the procession goes up it, against that. */
export const DRIFTS = 0.35;
/** How far apart the clusters of candles are along it, m, and how many each may have. */
const CLUSTER = 7,
  MOST = 10;
/** How far before and behind the barge most of them are, m. */
const NEAR = 260;

/** How many there are where, 0-1: most round the procession. */
const crowded = (s: number, barge: number) => 0.4 + 0.6 * (1 - ease(NEAR, NEAR * 2.6, Math.abs(s + 60 - barge))); // prettier-ignore

type Cluster = { x: number; y: number; own: number; count: number };
/** The candles that were set out from the banks and the boats: the clusters of them in view. */
export function clusters(stage: Stage, course: Course, barge: number, glim: number): Cluster[] {
  const gone = stage.time * DRIFTS;
  const out: Cluster[] = [];
  // By day a few are lit already.
  const share = 0.2 + 0.9 * glim;
  for (const [from, to] of course.seen)
    // Each keeps its number as it goes down the river, whatever part of that is in view.
    for (let k = Math.floor((from + gone) / CLUSTER); k * CLUSTER < to + gone; k++)
      for (const side of [-1, 1]) {
        const own = k * 2 + +(side > 0);
        const s = (k + 0.2 + 0.6 * stage.dice(own, 101)) * CLUSTER - gone;
        const lit = share * crowded(s, barge) - stage.dice(own, 102) * 0.75;
        if (lit <= 0) continue;
        const { x, y, angle, half } = course.at(s);
        // They are set out from the banks, and the boats push them there again.
        const off = side * half * (0.9 - 0.75 * stage.dice(own, 103) ** 1.4);
        const [px, py] = [x - Math.sin(angle) * off, y + Math.cos(angle) * off];
        if (!stage.sees(px, py, 6)) continue;
        out.push({ x: px, y: py, own, count: Math.ceil(clamp(lit * 1.8) * MOST) });
      }
  return out;
}
export const clusterLight = (mirror: Mirror, { x, y, count }: Cluster, glim: number) =>
  mirror.shine(x, y, 3.2 + 0.32 * count, 0.5 + 0.06 * count + 0.2 * glim, 2.6 + 0.2 * count);

export function cluster(stage: Stage, { x, y, own, count }: Cluster) {
  if (isHigh(stage)) {
    // They flicker by their color alone: a character that changes takes a moment to come up again.
    const flick = stage.dice(own, stage.beat(2, own * 0.13));
    stage.mark(x, y, count > 3 ? '*' : count > 1 ? '+' : '.', mix(0xffa030, FLAME, flick), floating(stage)); // prettier-ignore
    return;
  }
  // Apart from each other by two characters at least.
  const apart = [Math.max(1.3, stage.wide * 1.7), Math.max(0.9, stage.tall * 0.8)] as const;
  for (let i = 0; i < count; i++) {
    // By the golden angle none lies on another.
    const turn = i * 2.4 + stage.dice(own, 104) * 6.3 + stage.time * 0.03;
    const out = Math.sqrt(i);
    const bob = 0.3 * Math.sin(stage.time * 0.6 + own + i * 1.7);
    candle(stage, own * 16 + i, x + Math.cos(turn) * out * apart[0] + bob, y + Math.sin(turn) * out * apart[1]); // prettier-ignore
  }
}

/** One of them: a flame, and from close by its cup of leaves. */
function candle(stage: Stage, own: number, x: number, y: number) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const flick = stage.dice(own, stage.beat(4, own * 0.37) & 255);
  if (within(stage, 0.5)) cup(stage, col, row, own);
  stage.set(col, row, flick < 0.75 ? '*' : '+', mix(0xffb840, FLAME, flick), AFLOAT);
}
/** The cup of leaves, some with flowers in it. */
function cup(stage: Stage, col: number, row: number, own: number) {
  const leaf: Ink = own % 3 ? 0x86c860 : 0xff8fb8;
  stage.set(col - 1, row, '(', leaf, AFLOAT);
  stage.set(col + 1, row, ')', leaf, AFLOAT);
}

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

const PETALS: readonly Ink[] = [0xff7fb0, 0xffffff, 0xffc0d8, 0xffd84a];
/** Petals strewn on the water from the barge, which it leaves behind, and a wreath among them. */
export function petals(stage: Stage, course: Course, barge: number, more: number) {
  if (isHigh(stage)) return;
  const gone = stage.time * DRIFTS;
  const each = Math.max(1.3, stage.wide * 1.2);
  const [behind, ahead] = [70, 22];
  for (const [from, to] of course.seen) {
    const [first, last] = [Math.max(from, barge - behind), Math.min(to, barge + ahead)];
    for (let k = Math.floor((first + gone) / each); k * each < last + gone; k++)
      for (let i = 0; i < 4; i++) {
        const own = k * 4 + i;
        const s = (k + stage.dice(own, 111)) * each - gone;
        const away = s > barge ? (s - barge) / ahead : (barge - s) / behind;
        if (stage.dice(own, 112) > (0.5 + more) * (1 - away)) continue;
        const { half } = course.at(s);
        const [x, y] = course.place(s, (stage.dice(own, 113) * 2 - 1) * Math.min(half, 5 + 14 * away + 4)); // prettier-ignore
        if (!stage.sees(x, y, 2)) continue;
        const ink = PETALS[Math.floor(stage.dice(own, 114) * PETALS.length)]!;
        const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
        if (stage.dice(own, 115) < 0.05 && within(stage, 1.3)) {
          // A wreath.
          stage.set(col - 1, row, '(', 0x86c860, AFLOAT);
          stage.set(col, row, '%', ink, AFLOAT);
          stage.set(col + 1, row, ')', 0x86c860, AFLOAT);
        } else stage.set(col, row, "',`."[own & 3]!, ink, AFLOAT);
      }
  }
}

/** Strings along both banks: m from one bulb to the next, and from one lamp to the next. */
const BULBS = 2.6,
  LAMPS = 26;
const FLAGS: readonly Ink[] = [GOLD, WHITE, 0x7ab8ff];
export function banks(stage: Stage, course: Course, glim: number, wind: number) {
  // From farther up there are fewer of them, and they keep their places while the map pans.
  let each = BULBS;
  while (each < stage.wide * 1.7) each *= 2;
  const flags = within(stage, 1.5);
  const on = On.water | On.land | On.lit;
  for (const [from, to] of course.seen)
    for (const side of [-1, 1]) {
      for (let k = Math.ceil(from / each); k * each < to; k++) {
        const s = k * each;
        const { x, y, angle, half } = course.at(s);
        const off = side * (half - 0.3);
        const [px, py] = [x - Math.sin(angle) * off, y + Math.cos(angle) * off];
        if (!stage.sees(px, py, 2)) continue;
        if (flags && k & 1) {
          const flaps = Math.sin(stage.time * (1.5 + wind) + k) > 0;
          stage.mark(px, py, flaps ? 'v' : '~', FLAGS[((k >> 1) + 300) % FLAGS.length]!, on);
        } else if (!isHigh(stage)) bulb(stage, px, py, flags ? k >> 1 : k, glim, on);
        else stage.mark(px, py, '.', mix(0xc88830, FLAME, glim * 0.6), on);
      }
      for (let k = Math.ceil(from / LAMPS); k * LAMPS < to; k++) {
        const [x, y] = course.place(k * LAMPS, side * (course.at(k * LAMPS).half + 0.6));
        if (!stage.sees(x, y, 9)) continue;
        if (!isHigh(stage)) stage.glow(x, y, 6, 0xffc878, 0.15 + 0.6 * glim);
        if (!isHigh(stage)) stage.mark(x, y, glim > 0.4 ? 'O' : 'o', mix(0xd8c090, FLAME, glim), on);
        else if (k % (within(stage, 5) ? 2 : 4) === 0) stage.mark(x, y, 'o', mix(0xa87840, 0xffc060, glim), on); // prettier-ignore
      }
    }
}
