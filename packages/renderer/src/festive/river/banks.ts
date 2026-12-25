/**
 * Whoever waits for the barge on both banks: everybody holds a candle, and as it comes by they wave
 * white handkerchiefs. The light on the river is theirs, and of those in the boats.
 */
import { ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveStand } from '../stand';
import type { FestiveWeather } from '../weather';
import type { Course } from './course';
import { FLAME, floating, isHigh, WARM, WHITE } from './glim';
import type { Mirror } from './mirror';

/** From one to the next along a bank, and their rows, m from the water, with how full each is. */
const APART = 1.1,
  ROWS = [
    [0.5, 0.95],
    [2, 0.7],
    [3.6, 0.45],
  ] as const;
/** How far before and behind the barge the banks are at their fullest, m. */
const NEAR = 260;
const full = (s: number, barge: number) => 0.7 + 0.3 * (1 - ease(NEAR, NEAR * 2.6, Math.abs(s - barge))); // prettier-ignore

/** Their light on the water, in stretches so many m long, and on the ground they stand on. */
const STRETCH = 7,
  GROUND = 21;
export function bankLight(
  stage: Stage,
  mirror: Mirror,
  course: Course,
  barge: number,
  glim: number,
  { cover, gale }: FestiveWeather,
) {
  const high = isHigh(stage);
  const near = Math.round(barge / 25) * 25;
  const level = Math.round(glim * 40) / 40;
  // Where most candles are out little of their light is left.
  const left = Math.round((1 - 0.5 * cover - 0.1 * gale) * 20) / 20;
  const each = (
    step: number,
    shed: (x: number, y: number, half: number, angle: number, lit: number, own: number) => void,
  ) => {
    for (const [from, to] of course.seen)
      for (let k = Math.ceil(from / step); k * step < to; k++) {
        const { x, y, angle, half } = course.at(k * step);
        const lit = (0.35 + 0.65 * level) * full(k * step, near) * left;
        for (const side of [-1, 1])
          shed(x - Math.sin(angle) * side * half, y + Math.cos(angle) * side * half, half, angle, lit, k * 2 + +(side > 0)); // prettier-ignore
      }
  };
  mirror.keep(`${near}/${level}/${left}`, () =>
    each(
      STRETCH,
      (x, y, half, angle, lit, own) =>
      // Not as strong everywhere.
      mirror.shine(x, y, 8, (high ? 1.3 : 0.95) * lit * (0.75 + 0.5 * stage.dice(own, 101)), 5 + half * (high ? 0.45 : 0.22), angle), // prettier-ignore
    ),
  );
  if (!high)
    each(GROUND, (x, y, _half, _angle, lit) => stage.glow(x, y, 9, WARM, 0.12 + 0.3 * lit));
}

/** The flames of their candles; by day only some are lit, and in the rain those that a hand is held over. */
export function candles(
  stage: Stage,
  course: Course,
  barge: number,
  glim: number,
  { cover, gale }: FestiveWeather,
) {
  // prettier-ignore
  const high = isHigh(stage);
  // From farther up there are fewer of them, and they keep their places while the map pans.
  let each = APART;
  while (each < stage.wide * 1.25) each *= 2;
  const rows = high ? 1 : ROWS.length;
  const on = high ? floating(stage) : On.water | On.land | On.lit;
  for (const [from, to] of course.seen)
    for (let k = Math.ceil(from / each); k * each < to; k++) {
      const { x, y, angle, half } = course.at(k * each);
      const share = (0.05 + 0.95 * glim) * full(k * each, barge) * (1 - 0.62 * cover - 0.12 * gale);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      for (let i = 0; i < rows * 2; i++) {
        const own = k * 6 + i;
        const [back, holds] = ROWS[i >> 1]!;
        if (stage.dice(own, 102) > holds * share) continue;
        const off = (i & 1 ? 1 : -1) * (half + back + (stage.dice(own, 103) - 0.5) * 0.9);
        const ahead = (stage.dice(own, 104) - 0.5) * each * 0.7;
        // They flicker by their color alone: a character that changes takes a moment to come up.
        const flick = stage.dice(own, stage.beat(3, own * 0.37) & 255);
        const [px, py] = [x - sin * off + cos * ahead, y + cos * off + sin * ahead];
        const ink = mix(0xffa83c, FLAME, flick);
        if (stage.stand) holder(stage.stand, px, py, ink, own, on);
        else stage.mark(px, py, '*', ink, on);
      }
    }
}

/** Whoever holds one, or waves: white and yellow, as most there. */
const SHIRTS: readonly Ink[] = [0xe8e2d6, 0xd9b83c, 0xcfd4dc, 0xb0a898];
const someone = (own: number) => ({ coat: mix(SHIRTS[own & 3]!, 0, 0.3), hair: 0x7a5c4c, on: On.land }); // prettier-ignore
/** On a map that leans it burns before the chest of somebody who stands there. */
function holder(stand: FestiveStand, x: number, y: number, ink: Ink, own: number, on: number) {
  const head = stand.figure(stand.relief.at(x, y), someone(own));
  stand.relief.put(head.across + (head.x ? 0 : 1), head.down + (head.x ? 1 : 0), 1.7, '*', ink, on);
}

/** How far from the barge they wave as it comes by, m, and how far once it was greeted. */
const WAVES = 110,
  CHEERS = 260;
const CLOTH: Ink = WHITE;
export function kerchiefs(
  stage: Stage,
  course: Course,
  barge: number,
  cheer: number,
  cover: number,
) {
  if (isHigh(stage)) return;
  const reach = WAVES + (CHEERS - WAVES) * cheer;
  const each = Math.max(2.4, stage.wide * 2.6);
  for (const [from, to] of course.seen) {
    const [first, last] = [Math.max(from, barge - reach), Math.min(to, barge + reach)];
    for (let k = Math.ceil(first / each); k * each < last; k++) {
      const { x, y, angle, half } = course.at(k * each);
      const near = 1 - Math.abs(k * each - barge) / reach;
      for (const side of [-1, 1]) {
        const own = k * 2 + +(side > 0);
        // Now this one and now that one waves, and lets the arm rest again.
        if (stage.dice(own, 200 + (stage.beat(0.25, own * 0.61) & 63)) > (0.15 + 0.55 * near + 0.3 * cheer) * (1 - 0.6 * cover * (1 - cheer))) continue; // prettier-ignore
        const swing = Math.sin(stage.time * 5 + own * 2.4);
        const off = side * (half + 1.2 + 2.6 * stage.dice(own, 105));
        const [px, py] = [x - Math.sin(angle) * off, y + Math.cos(angle) * off];
        const [glyph, on] = [swing > 0 ? '~' : 'v', On.water | On.land | On.lit];
        const { stand } = stage;
        if (stand) {
          const arms = swing > 0 ? 'right' : 'left';
          const head = stand.figure(stand.relief.at(px, py), { ...someone(own), arms });
          stand.overhead(stand.relief, head, 0.6, swing > 0 ? 1 : -1, glyph, CLOTH, on);
        } else stage.mark(px + swing * Math.max(0.35, stage.wide * 0.5), py, glyph, CLOTH, on);
      }
    }
  }
}
