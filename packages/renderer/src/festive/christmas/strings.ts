/**
 * Strings of bulbs: across the streets, along the eaves, on the plazas' paths and over the crowns of
 * their trees. Nearly all are of a warm gold, and the light runs along them.
 */
import { dimmed, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { yields } from '../shelter';
import { GLIMMERS, GOLD, GREEN, RED, shine, WARM } from './light';

/** What colors come after each other on a string: warm gold, on some with a red or a green one now and then. */
const MAKES: readonly (readonly Ink[])[] = [
  [WARM, WARM, WARM, WARM],
  [GOLD, WARM, GOLD, RED],
  [GOLD, WARM, GOLD, GREEN],
  [GOLD, WARM, GOLD, WARM],
];
/** Most have the gold alone. */
const CHOICE = [0, 3, 1, 0, 3, 0, 2, 3];
/** Which of the makes hangs at a house, on a street or in a crown, by its own number. */
export const makeOf = (own: number) => CHOICE[own & 7]!;
/** Each bulb's brightness as the light runs past it, its own white in the middle. */
const steps = (ink: Ink) => [dimmed(ink, 0.45), dimmed(ink, 0.12), ink, mix(ink, 0xffffff, 0.35)]; // prettier-ignore
const RUNS = MAKES.map((make) => make.map(steps));
/** What a bulb looks like, by how bright it is. */
const BULB = '**oo';
/** The small ones between two of those. */
const SMALL = MAKES.map((make) => make.map((ink) => dimmed(ink, 0.35)));
const DARK: Ink = 0x7a7f88;

/** From where on a character covers too much for more than a glitter along the streets, m. */
export const FAR = 2.4;

export type Bulbs = {
  night: number;
  own: number;
  out?: boolean;
  /** Which of the makes it is. */
  make?: number;
  /** 0-1: brighter and quicker, since somebody clicked. */
  shows?: number;
  on?: number;
  /** How far one lights the ground, m; none if not told. */
  reach?: number;
  /** How far the wind has swung its middle, m east and south (shelter.ts). */
  swing?: readonly [number, number] | undefined;
  /** How far its leaves are aside (touch/parting.ts), and its bulbs with them, 0-1. */
  open?: number;
  /** How many of the bulbs of a crown the storm has put out, 0-1. */
  fails?: number;
};

/** Of all the strings, how many a storm puts out, one by one: a wet plug, a loose wire. */
const FAILS = 0.42;
/** Whether the one with this number of its own is out by now. */
export const failed = (own: number, gale: number, share = FAILS) => yields(own, 137, share * gale);

/** One in how many characters of a string lights the ground, an even number, if they are so far apart. */
const LIGHTS = 8;
const eachOf = (apart: number) => 2 * Math.max(2, Math.round(LIGHTS / apart / 2));

/** One string from here to there: a thin row of dots, every third of them a bulb. */
export function string(
  stage: Stage,
  x: number,
  y: number,
  toX: number,
  toY: number,
  { night, own, out, make = 0, shows = 0, on = 0, reach = 0, swing }: Bulbs,
) {
  const { wide, tall, time } = stage;
  const dx = toX - x,
    dy = toY - y;
  if (!stage.sees(x + dx / 2, y + dy / 2, (Math.abs(dx) + Math.abs(dy)) / 2 + reach)) return;
  const count = Math.max(1, Math.round(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall)));
  const lit = !out && night > 0.3;
  const rule = lit ? on | On.lit : on;
  // A light on the ground for every few m of it.
  const each = eachOf(Math.hypot(dx, dy) / count);
  for (let i = 0; i <= count; i++) {
    let px = x + (dx * i) / count,
      py = y + (dy * i) / count;
    if (swing) {
      // Its ends are tied.
      const slack = 4 * (i / count) * (1 - i / count);
      px += swing[0] * slack;
      py += swing[1] * slack;
    }
    // What is under it shows between them.
    if (i & 1) continue;
    const k = Math.floor(i / 6);
    const bright = shows > 0.3 ? 3 : brightOf(time, make, own, k);
    if (i % 6)
      stage.mark(px, py, '.', out ? DARK : lit && bright < 3 ? SMALL[make]![k & 3]! : MAKES[make]![k & 3]!, rule); // prettier-ignore
    else {
      const color = out ? DARK : lit ? RUNS[make]![k & 3]![bright]! : MAKES[make]![k & 3]!;
      stage.mark(px, py, lit ? BULB[bright]! : 'o', color, rule);
    }
    if (lit && reach && i % each === 2)
      shine(stage, px, py, reach, MAKES[make]![k & 3]!, GLIMMERS.string * (1 + 0.6 * shows) * night); // prettier-ignore
  }
}
/** Which of its brightnesses the `k`th bulb of a string is at. */
function brightOf(time: number, make: number, own: number, k: number) {
  const turn = (k - Math.floor(time * (make ? 2.4 : 1.6)) - own) & 3;
  if (turn === 0) return 3;
  if (make) return turn === 3 ? 1 : 2;
  return Math.sin(time * 1.2 + own) > -0.3 ? 2 : 1;
}
/** Bulbs along the edge of a roof, at every other character of it, whose corners `path` has: x and y of each. */
export function round(
  stage: Stage,
  path: readonly number[],
  own: number,
  shows: number,
  night: number,
) {
  const { wide, tall, time } = stage;
  const make = makeOf(own);
  const corners = path.length / 2;
  let k = 0;
  for (let v = 0; v < corners; v++) {
    const w = (v + 1) % corners;
    const [x, y] = [path[v * 2]!, path[v * 2 + 1]!];
    const dx = path[w * 2]! - x,
      dy = path[w * 2 + 1]! - y;
    const count = Math.max(1, Math.round(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall)));
    const each = eachOf(Math.hypot(dx, dy) / count);
    for (let i = 0; i < count; i++, k++) {
      if (k & 1) continue;
      const which = k >> 1;
      const bright = shows > 0.3 ? 3 : brightOf(time, make, own, which);
      stage.mark(
        x + (dx * i) / count,
        y + (dy * i) / count,
        BULB[bright]!,
        RUNS[make]![which & 3]![bright]!,
        On.lit | On.any,
      );
      if (k % each === 2) shine(stage, x + (dx * i) / count, y + (dy * i) / count, 3.5 + wide / 2, MAKES[make]![which & 3]!, GLIMMERS.string * (1 + 0.6 * shows) * night); // prettier-ignore
    }
  }
}

const GOLDEN = 2.399963;
/** Those farther out stay with the outline of a tree whose leaves are aside, crown radii. */
const RIM = 0.85;
/** A crown of a plaza's tree with some bulbs in it, which twinkle. */
export function canopy(
  stage: Stage,
  x: number,
  y: number,
  radius: number,
  { night, own, out, shows = 0, swing = [0, 0], fails = 0, open = 0 }: Bulbs,
) {
  if (!stage.sees(x, y, radius + 6)) return;
  const { wide, tall, time } = stage;
  const lit = !out && night > 0.3;
  const make = makeOf(own);
  const on = lit ? On.over | On.lit : On.over;
  if (lit) shine(stage, x, y, radius + 5, own % 2 ? WARM : GOLD, GLIMMERS.string * (1 + 0.6 * shows) * night); // prettier-ignore
  // As many as leave the leaves between them to be seen.
  const count = Math.min(90, Math.floor((Math.PI * radius * radius) / (15 * wide * tall)));
  for (let i = 0; i < count; i++) {
    const far = Math.sqrt((i + 0.5) / count) * radius * 0.97;
    const turn = i * GOLDEN + own;
    if (fails && stage.dice(own * 128 + i, 138) < fails) continue;
    if (far < RIM * radius && stage.dice(own * 128 + i, 139) < open) continue;
    const twinkle = stage.dice(own * 128 + i, Math.floor(time * 0.9 + stage.dice(i, 14)));
    const bright = shows > 0.3 ? 3 : twinkle < 0.3 ? 0 : twinkle < 0.75 ? 2 : 3;
    const color = out ? DARK : lit ? RUNS[make]![i & 3]![bright]! : MAKES[make]![i & 3]!;
    stage.mark(x + swing[0] + Math.cos(turn) * far, y + swing[1] + Math.sin(turn) * far, lit ? BULB[bright]! : i % 3 ? '.' : 'o', color, on); // prettier-ignore
  }
}
