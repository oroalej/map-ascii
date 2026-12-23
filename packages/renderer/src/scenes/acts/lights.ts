import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { windToward } from '../gusts';
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../stage';

const WINDOW: Ink = 0xffc65c;
const FLAME: Ink = 0xffd36b;
const FLAME_HEART: Ink = 0xfff4c8;
const GLOW: Ink = 0xff9a3c;
const WAX: Ink = 0xf4e6c8;
const PAPER_RED: Ink = 0xf0442e;
const GOLD: Ink = 0xffc24a;
/** Seconds a light takes to come on, or to go out. */
const KINDLES = 0.7;
/** Characters from one to the next that leave room for a whole candle. */
const ROOM = 6.5;

type Light = {
  x: number;
  y: number;
  /** Its own number among all lights of the scene. */
  own: number;
  strength: number;
  /** There is room round it to draw all of it, not only its light. */
  whole: boolean;
};

/** How large a block of houses is that one line feeds, m: all of it goes dark at once. */
const BLOCK = 42;
/** How much later than its turn a block can go, as a share of all the seconds that takes. */
const UNEVEN = 0.22;
/** How long the light sinks before it is out, s. */
const SINKS = 0.45;

/** How much light a power cut leaves at a place, m from the middle, 0-1. */
function cutAt(
  stage: Stage,
  { cut, radius }: SceneActOf<'lights'>,
  [dx, dy]: readonly [number, number],
  time: number,
) {
  if (!cut || time < cut.at) return 1;
  const [wx, wy] = windToward(cut.toward);
  const [across, down] = [Math.floor(dx / BLOCK), Math.floor(dy / BLOCK)];
  const along = ((across + 0.5) * wx + (down + 0.5) * wy) * BLOCK;
  const turn = clamp(0.5 + along / (2 * radius)) * (1 - UNEVEN) + UNEVEN * stage.dice((across & 63) * 64 + (down & 63), 6); // prettier-ignore
  return 1 - clamp((time - cut.at - turn * cut.seconds) / SINKS);
}

/** How large the part of a house is that a window lights, m. */
const LIT_ROOM = [9, 7] as const;

/** The windows of a house, on the roof it shows us: only where there is one. */
function drawWindow(stage: Stage, { x, y, own, strength }: Light) {
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  // Somebody walks past it, or the fan turns.
  const flicker = 0.9 + 0.1 * Math.sin(stage.time * 1.3 + stage.dice(own, 7) * 40);
  const color = mix(WINDOW, FLAME_HEART, stage.dice(own, 8) * 0.45);
  const long = Math.round(clamp(LIT_ROOM[0] / wide, 2, 5) - stage.dice(own, 9)),
    deep = Math.round(clamp(LIT_ROOM[1] / tall, 1, 2));
  for (let down = 0; down < deep; down++)
    for (let i = 0; i < long; i++)
      stage.set(col + i, row + down, '#', dimmed(color, 1 - strength * flicker), On.lit | On.roofs);
  stage.glow(x + wide, y, wide * 3.2, GLOW, 0.5 * strength * flicker);
}

/** Flames as they lick: a little to either side, and now and then low. */
const LICKS = ['^', '*', '^', "'", '*', '^', '"', '*'];

function drawCandle(stage: Stage, { x, y, own, strength, whole }: Light) {
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  const beat = stage.beat(5, stage.dice(own, 3)) & 255;
  const flicker = 0.82 + 0.18 * stage.dice(own, 900 + beat);
  const [cx, cy] = [(col + 0.5) * wide, (row + 0.5) * tall];
  stage.glow(cx, cy, wide * (whole ? 11 : 5), GLOW, strength * flicker * 0.7);
  const lit = strength > 0.35;
  const flame = LICKS[Math.floor(stage.dice(own, 300 + beat) * LICKS.length)]!;
  const heart = mix(FLAME, FLAME_HEART, flicker);
  if (!whole) {
    // From afar it is its flame.
    if (lit) stage.set(col, row, flame, heart, On.lit);
    return;
  }
  // Wax, with a margin of dark ground so that it stands by itself.
  for (let down = -2; down <= 1; down++)
    for (let side = -2; side <= 2; side++) stage.clear(col + side, row + down, On.lit);
  const waxOf = (share: number) =>
    dimmed(mix(WAX, GLOW, 0.25), 1 - (0.42 + 0.58 * strength) * share);
  if (lit) {
    stage.set(col, row - 2, flame, heart, On.lit);
    stage.set(col, row - 1, '@', FLAME, On.lit);
  }
  stage.set(col, row, '#', waxOf(1), On.lit);
  stage.set(col - 1, row + 1, '(', waxOf(0.55), On.lit);
  stage.set(col, row + 1, '#', waxOf(0.75), On.lit);
  stage.set(col + 1, row + 1, ')', waxOf(0.55), On.lit);
}

function drawLantern(stage: Stage, { x, y, own, strength }: Light) {
  const { wide, tall } = stage;
  const swing = Math.sin(stage.time * 1.7 + stage.dice(own, 4) * 20) * 1.1;
  const col = Math.floor(x / wide + swing),
    row = Math.floor(y / tall);
  const hook = Math.floor(x / wide);
  stage.glow(x, y, wide * 8, PAPER_RED, 0.6 * strength);
  const red = dimmed(PAPER_RED, 0.75 * (1 - strength)),
    gold = dimmed(GOLD, 0.7 * (1 - strength));
  stage.set(hook, row - 2, '|', 0x8a7a5a, On.lit);
  const put = (line: string, down: number, colors: readonly Ink[]) =>
    [...line].forEach((glyph, i) =>
      stage.set(col + i - (line.length >> 1), row + down, glyph, colors[i]!, On.lit),
    );
  put('=#=', -1, [gold, gold, gold]);
  put('(###)', 0, [red, red, mix(red, FLAME_HEART, 0.6 * strength), red, red]);
  put('(###)', 1, [red, red, mix(red, FLAME_HEART, 0.4 * strength), red, dimmed(red, 0.2)]);
  put('=#=', 2, [gold, gold, gold]);
  stage.set(col, row + 3, '!', gold, On.lit);
}

const DRAW = { windows: drawWindow, candles: drawCandle, lanterns: drawLantern };

/** Where the `n`th stands, m from the middle: evenly on the circle, or evenly scattered in it. */
function placeOf(
  stage: Stage,
  { count, radius, ring }: SceneActOf<'lights'>,
  n: number,
  own: number,
) {
  // The first at the top, then the way a clock goes.
  const round = (n / count) * 2 * Math.PI - Math.PI / 2;
  if (ring) return [Math.cos(round) * radius, Math.sin(round) * radius] as const;
  if (count === 1) return [0, 0] as const;
  // By the golden angle they keep their distance; a little off, so nobody sees the order.
  const turn = n * 2.399963 + stage.dice(own, 1) * 0.7;
  const out = Math.sqrt((n + 0.5) / count) * radius * (0.92 + 0.16 * stage.dice(own, 2));
  return [Math.cos(turn) * out, Math.sin(turn) * out] as const;
}

export const lights: Act<'lights'> = (stage, act, time, seed) => {
  const [x, y] = stage.spot(act.at);
  const { radius, count, seconds, of, ring, out } = act;
  if (!stage.sees(x, y, radius + 11 * stage.wide)) return;
  const apart = ring ? (2 * Math.PI * radius) / count : radius * Math.sqrt(Math.PI / count);
  const whole = count === 1 || apart > ROOM * stage.wide;
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n;
    const [dx, dy] = placeOf(stage, act, n, own);
    if (!stage.sees(x + dx, y + dy, 11 * stage.wide)) continue;
    // On a circle one after the other, else from the middle outward, but not in order.
    const turn = ring ? n / count : 0.6 * Math.sqrt(n / count) + 0.4 * stage.dice(own, 5);
    const on = clamp((time - turn * seconds) / KINDLES);
    const strength = (out ? 1 - on : on) * cutAt(stage, act, [dx, dy], time);
    // Candles and lanterns are there before they are lit, and after.
    if (strength <= 0 && !(whole && of !== 'windows')) continue;
    DRAW[of](stage, { x: x + dx, y: y + dy, own, strength, whole });
  }
};
