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
/** How far any of them shines at most, m. */
const SHINES = 9;

type Light = {
  x: number;
  y: number;
  /** Its own number among all lights of the scene. */
  own: number;
  strength: number;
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

/** How large the part of a house is that a window lights, and how far that shines, m. */
const LIT_ROOM = [3.6, 2.4] as const,
  WINDOW_SHINES = 5;

/** Light from a house: only where there is one. */
function drawWindow(stage: Stage, { x, y, own, strength }: Light) {
  const { wide, tall } = stage;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  // Somebody walks past it, or the fan turns.
  const flicker = 0.9 + 0.1 * Math.sin(stage.time * 1.3 + stage.dice(own, 7) * 40);
  const color = mix(WINDOW, FLAME_HEART, stage.dice(own, 8) * 0.45);
  const long = Math.max(1, Math.round(LIT_ROOM[0] / wide - stage.dice(own, 9))),
    deep = Math.max(1, Math.round(LIT_ROOM[1] / tall));
  for (let down = 0; down < deep; down++)
    for (let i = 0; i < long; i++)
      stage.set(col + i, row + down, '#', dimmed(color, 1 - strength * flicker), On.lit | On.roofs);
  stage.glow(x + wide, y, WINDOW_SHINES, GLOW, 0.5 * strength * flicker);
}

/** Flames as they lick: a little to either side, and now and then low. */
const LICKS = "*+*'*%*";
/** How far a candle shines, and a lantern, m. */
const CANDLE_SHINES = 5,
  LANTERN_SHINES = 6;

function drawCandle(stage: Stage, { x, y, own, strength }: Light) {
  const beat = stage.beat(5, stage.dice(own, 3)) & 255;
  const flicker = 0.82 + 0.18 * stage.dice(own, 900 + beat);
  stage.glow(x, y, CANDLE_SHINES, GLOW, strength * flicker * 0.7, 0.3);
  if (strength < 0.35) return stage.mark(x, y, 'o', dimmed(WAX, 0.4));
  const flame = LICKS[Math.floor(stage.dice(own, 300 + beat) * LICKS.length)]!;
  stage.mark(x, y, flame, mix(FLAME, FLAME_HEART, flicker), On.lit);
}

/** A round lantern of red paper on a string, a golden ring on top of it. */
function drawLantern(stage: Stage, { x, y, own, strength }: Light) {
  const { wide } = stage;
  const swing = Math.sin(stage.time * 1.7 + stage.dice(own, 4) * 20) * 0.15;
  const red = dimmed(PAPER_RED, 0.75 * (1 - strength)),
    gold = dimmed(GOLD, 0.7 * (1 - strength));
  stage.glow(x, y, LANTERN_SHINES, PAPER_RED, 0.6 * strength, 2.2);
  const [col, row] = [Math.floor((x + swing) / wide), Math.floor(y / stage.tall)];
  if (wide < PAPER)
    for (const side of [-1, 1]) stage.set(col + side, row, side < 0 ? '(' : ')', red, On.lit);
  stage.set(col, row, wide < PAPER ? '#' : 'O', wide < PAPER ? gold : mix(red, gold, 0.3), On.lit);
}
/** From how many m a character on a lantern is no more than one. */
const PAPER = 0.45;

/** How far a lamp shines, m. */
const LAMP_SHINES = 9;
/** A lamp over a door or a street: it burns steadily, and lights the ground all round it. */
function drawLamp(stage: Stage, { x, y, own, strength }: Light) {
  const breath = 0.96 + 0.04 * Math.sin(stage.time * 7 + stage.dice(own, 10) * 20);
  stage.glow(x, y, LAMP_SHINES, 0xffc070, strength * breath, 3);
  stage.mark(x, y, strength > 0.35 ? '*' : 'o', mix(0x8a7a60, 0xfff0c0, strength), On.lit | On.over); // prettier-ignore
}

const DRAW = { windows: drawWindow, candles: drawCandle, lanterns: drawLantern, lamps: drawLamp };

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
  if (!stage.sees(x, y, radius + SHINES)) return;
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n;
    const [dx, dy] = placeOf(stage, act, n, own);
    if (!stage.sees(x + dx, y + dy, SHINES)) continue;
    // On a circle one after the other, else from the middle outward, but not in order.
    const turn = ring ? n / count : 0.6 * Math.sqrt(n / count) + 0.4 * stage.dice(own, 5);
    const on = clamp((time - turn * seconds) / KINDLES);
    const strength = (out ? 1 - on : on) * cutAt(stage, act, [dx, dy], time);
    // Candles, lanterns and lamps are there before they are lit, and after.
    if (strength <= 0 && of === 'windows') continue;
    DRAW[of](stage, { x: x + dx, y: y + dy, own, strength });
  }
};
