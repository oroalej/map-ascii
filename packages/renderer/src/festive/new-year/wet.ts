/**
 * New Year in the rain: what gets wet goes out and leaves steam, or never opens; and those who stay
 * out have umbrellas over them. That midnight showers send some inside and leave others at it is
 * what accounts of other places say (the city brief); how much of it goes out is illustrative.
 */
import { ARTS } from '../../drawings/stamps';
import { noise } from '../../scenes/noise';
import { clamp, dimmed, ease, mix, On, scaleOf, type Ink, type Stage } from '../../scenes/stage';
import { sample } from '../../life/random';
import type { FestiveFrame } from '../types';
import { RAINCOATS, raincoatsOf, UMBRELLAS, umbrellasOf } from '../weather';
import { billow, type Shot } from './bursts';
import type { Doings } from './clock';

export type Weather = Pick<Doings, 'cover' | 'gale'>;

/** Of what is lit in the rain, how much goes out before its time; and more of it in a storm. */
const DOUSED = [0.55, 0.3] as const;
/** When it does, s after it was lit, and how long it steams then. */
const GOES_OUT = [3.5, 4.5] as const,
  STEAMS = 6.5;
/** Of so many that rain begins on, all have made up their minds in this part of `cover`. */
const SOON = 0.08;
/** 0-1: how surely one of them goes out. */
const isDoused = (own: number, { cover, gale }: Weather) =>
  ease(0, SOON, DOUSED[0] * cover + DOUSED[1] * gale - sample(own, 0, 381));
const goesOut = (own: number) => GOES_OUT[0] + GOES_OUT[1] * sample(own, 1, 381);
/** What the rain leaves of a fire lit `age` s ago, 0-1. */
export const burnsIn = (own: number, age: number, weather: Weather) =>
  1 - isDoused(own, weather) * ease(-1.4, 0, age - goesOut(own));
/** Fewer have anything lit at all, 0-1: the others leave it in its box. */
const KEPT = [0.25, 0.25] as const;
export const isKept = (own: number, { cover, gale }: Weather) =>
  sample(own, 2, 381) < KEPT[0] * cover + KEPT[1] * gale;

/** Wet steam, lighter than smoke. */
const STEAM: readonly Ink[] = Array.from({ length: 12 }, (_, i) => mix(0x4c545f, 0x808a98, i / 11));
/** The steam of what the rain has put out, puff after puff down the wind. */
export function steam(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  age: number,
  weather: Weather,
  { dir, strength }: FestiveFrame['wind'],
) {
  const since = age - goesOut(own) + 0.4;
  const sure = isDoused(own, weather);
  if (since <= 0 || since > STEAMS + 2 || sure < 0.5 || stage.wide > 2.6) return;
  const gone = 0.7 + 1.4 * strength;
  for (let n = 0; n < 4; n++) {
    // Each comes off it, and grows and thins out as it goes.
    const at = since - n * 1.5;
    const share = at / 3.2;
    if (at <= 0 || share >= 1 || at > since || n * 1.5 > STEAMS) continue;
    const [px, py] = [x + dir[0] * gone * at, y + dir[1] * gone * at];
    const size = Math.max(1.1, stage.wide * 1.5) * (1 + 1.5 * share);
    billow(stage, px, py, size, { thick: 1.6 * (1 - share), own: own % 29 + n, clump: size, grays: STEAM }); // prettier-ignore
  }
  if (since < STEAMS) stage.mark(x, y, since < 1.2 ? '%' : 'o', since < 1.2 ? 0xb06a48 : 0x6b6570, On.land); // prettier-ignore
}

/** How many rockets never open: in the rain, and more in a storm. */
const FIZZLES = [0.26, 0.24] as const;
export const isDud = (id: number, { cover, gale }: Weather) =>
  sample(id, 3, 381) < FIZZLES[0] * cover + FIZZLES[1] * gale;
/** One that goes up in the rain: it opens lower, dimmer and half behind a cloud, or not at all. */
export function soaked(shot: Shot, weather: Weather): Shot {
  const { cover, gale } = weather;
  if (!cover) return shot;
  const veil = cover * (0.55 + 0.35 * sample(shot.id, 4, 381)) * (1 + 0.1 * gale);
  return { ...shot, radius: shot.radius * (1 - 0.2 * cover), veil, fizzles: shot.fizzles ?? isDud(shot.id, weather) }; // prettier-ignore
}

/** How many of those out have an umbrella: nearly all, for they stand still. */
const SHARE = 0.86;
/** `many`: one of theirs is over two of them. */
export const isUnder = (own: number, weather: Weather, many = 1) =>
  sample(own, 5, 381) < umbrellasOf(SHARE, weather) * many;

/** Up to so many m a character an umbrella is a round of two rows, and a tip between two characters. */
const ROUND = 1.25,
  PAIR = 3;
const ROOFS = ['/##\\', '\\##/'],
  /** As its owner jumps it comes nearer to whoever looks down. */
  RAISED = ['/@@\\', '\\@@/'],
  BLOWN = ['\\==/', '/==\\'];
/** How far out of an umbrella's middle its rim is, m. */
export const rimOf = ({ wide }: Pick<Stage, 'wide'>) => (wide < 0.55 ? 0.9 : wide <= ROUND ? 2 * wide : wide); // prettier-ignore
/** Somebody's umbrella; `up`: they jump under it. */
export function brolly(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  up: boolean,
  { gale }: Weather,
) {
  const { wide, tall } = stage;
  if (!stage.sees(x, y, 3 * wide)) return;
  const paint = UMBRELLAS[Math.floor(sample(own, 6, 381) * UMBRELLAS.length)]!;
  const on = On.land | On.lit;
  const lit = up ? mix(paint, 0xffffff, 0.3) : paint;
  const size = scaleOf(stage);
  const steps = size < 2 ? ARTS.umbrella[size] : undefined;
  if (steps) {
    const step = stage.beat(up ? 2 : 0.4, sample(own, 7, 381)) % steps.length;
    stage.whole(x, y, () => stage.art(`umbrella${size}/${step}`, steps[step]!, x, y, { paint: lit }, { on, bare: true })); // prettier-ignore
    return;
  }
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  stage.whole(x, y, () => {
    if (wide > PAIR) return stage.set(col, row, up ? '@' : 'O', lit, on);
    if (wide > ROUND) {
      stage.set(col - 1, row, '(', mix(lit, 0xffffff, 0.15), on);
      stage.set(col, row, '@', mix(lit, 0xffffff, 0.4), on);
      return stage.set(col + 1, row, ')', lit, on);
    }
    // Now and then a gust turns one inside out.
    const blown = gale > 0.5 && (stage.beat(0.6, sample(own, 8, 381)) & 15) === 0;
    const rows = blown ? BLOWN : up ? RAISED : ROOFS;
    const left = col - rows[0]!.length / 2 + 1;
    for (const [down, glyphs] of rows.entries())
      for (let n = 0; n < glyphs.length; n++)
        stage.set(left + n, row + down, glyphs[n]!, down ? mix(lit, 0, 0.12) : mix(lit, 0xfff0d8, 0.28), on); // prettier-ignore
  });
}

const TARPS: readonly Ink[] = [0x4a7fc0, 0x3f8f86, 0xc98a45, 0x4a7fc0];
/** A sheet of canvas `long` by `deep` m over something, tied down at its corners: the wind runs through it. */
export function tarp(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  [long, deep]: readonly [number, number],
  { strength }: FestiveFrame['wind'],
  /** How far it is out, 0-1. */
  spread = 1,
) {
  if (spread <= 0) return;
  const { wide, tall, time } = stage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const paint = TARPS[own % TARPS.length]!;
  const reach = Math.hypot(long, deep) / 2 + wide;
  const runs = time * (0.3 + 0.5 * strength);
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const [u, v] = [(dx * cos + dy * sin) / long + 0.5, (dy * cos - dx * sin) / deep + 0.5];
      if (u < 0 || v < 0 || u > spread || v > 1) continue;
      // Folds run along it, a few m apart.
      const fold = ((((u * long) / 2.6 + v * 0.7 - runs + own * 0.37) % 1) + 1) % 1;
      const crest = fold < 0.26;
      const edge = Math.min(u, 1 - u) * long < wide * 0.7 && Math.min(v, 1 - v) * deep < tall * 0.7;
      stage.set(col, row, edge ? '+' : crest ? '=' : '#', edge ? 0xe8e2d4 : mix(paint, crest ? 0xffffff : 0, crest ? 0.3 : 0.12), On.land | On.lit); // prettier-ignore
    }
}

/** Red paper that the rain carries off along the curb, over `long` m each way from a place. */
export function washed(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  long: number,
  dense: number,
  rain: number,
) {
  if (dense <= 0.05 || stage.wide > 2.6) return;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const step = Math.max(stage.wide / Math.max(0.3, Math.abs(cos)), 1);
  for (let at = -long; at < long; at += step) {
    const n = Math.round(at / step);
    // It comes in clumps, which drift along with the water.
    const clump = noise((at - stage.time * 0.55 * rain) / 2.3 + own, 3.5, 12);
    const aside = 0.3 * Math.sin(at * 0.7 + own);
    const [px, py] = [x + cos * at - sin * aside, y + sin * at + cos * aside];
    const ends = 1 - (at / long) ** 2;
    if (clump < 0.36 + 0.3 * dense * ends) {
      const kind = stage.dice(n + 40, own & 15);
      stage.mark(px, py, '%;~#'[Math.floor(kind * 4)]!, dimmed(0xe0484a, 0.12 + 0.35 * kind), On.land); // prettier-ignore
    } else if (rain > 0.3 && clump < 0.8) stage.mark(px, py, '~', mix(0x35506c, 0x5f86a8, clamp(clump)), On.land); // prettier-ignore
  }
}

/** How far the wind blows the sparks of a fountain in the rain, of their own reach. */
export const leaning = ({ dir, strength }: FestiveFrame['wind'], cover: number) =>
  [dir[0] * strength * 0.42 * cover, dir[1] * strength * 0.42 * cover] as const;
/** How far a string of firecrackers gets, m, of the `long` it is: where it is wet it goes no farther. */
export const stopsAt = (own: number, long: number, weather: Weather) =>
  isDoused(own, weather) > 0.5 ? long * (0.35 + 0.3 * sample(own, 9, 381)) : long;

/** The raincoat of one without an umbrella, if they have one. */
export const coatOf = (own: number, weather: Weather) =>
  sample(own, 10, 381) < raincoatsOf(weather) ? RAINCOATS[own % RAINCOATS.length]! : undefined;

const SHINE: Ink = 0xffbe70;
/** The lamps' light in the wet ground round those who are out, `radius` m each way: short streaks of it. */
export function shine(stage: Stage, x: number, y: number, radius: number, wet: number) {
  if (wet < 0.3 || stage.wide > 2.6) return;
  const { wide, tall } = stage;
  for (let row = Math.floor((y - radius) / tall); row <= (y + radius) / tall; row++)
    for (let col = Math.floor((x - radius) / wide); col <= (x + radius) / wide; col++) {
      const off =
        (((col + 0.5) * wide - x) ** 2 + ((row + 0.5) * tall - y) ** 2) / (radius * radius);
      // Two next to each other at least, or it would be but dots.
      const grain = stage.grain(col >> 1, row, 383);
      if (off >= 1 || grain > 0.2 * wet * (1.15 - off)) continue;
      stage.set(col, row, grain < 0.05 ? '=' : '-', dimmed(SHINE, 0.42 + 0.4 * off), On.land);
    }
}
