/**
 * Strings of bulbs: across the streets, along the eaves, on the plazas' paths and over the crowns of
 * their trees. Some are warm white and breathe; on the others the colors run after each other.
 */
import { dimmed, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';

/** What colors come after each other on a string: warm white, all of them, or two. */
const MAKES: readonly (readonly Ink[])[] = [
  [WARM, WARM, WARM, WARM],
  [RED, GOLD, GREEN, WARM],
  [RED, WHITE, RED, GOLD],
  [GREEN, GOLD, GREEN, RED],
];
/** Each bulb's brightness as the light runs past it, its own white in the middle. */
const steps = (ink: Ink) => [dimmed(ink, 0.45), dimmed(ink, 0.12), mix(ink, 0xffffff, 0.12), mix(ink, 0xffffff, 0.5)]; // prettier-ignore
const RUNS = MAKES.map((make) => make.map(steps));
/** What a bulb looks like, by how bright it is. */
const BULB = '**oo';
/** Its cord by night, in the light of the bulb beside it. */
const CORDS = MAKES.map((make) => make.map((ink) => dimmed(ink, 0.5)));
const CORD: Ink = 0x6a6450,
  DARK: Ink = 0x7a7f88;

/** From where on a character covers too much for the cord between two bulbs, m. */
export const FAR = 2.4;

export type Bulbs = {
  night: number;
  own: number;
  out?: boolean;
  /** Which colors it has: 0 is warm white, and 1-3 are colored. */
  make?: number;
  /** 0-1: brighter and quicker, since somebody clicked. */
  shows?: number;
  on?: number;
  /** How far one lights the ground, m; none if not told. */
  reach?: number;
};

/** One in how many characters of a string lights the ground, an even number, if they are so far apart. */
const LIGHTS = 8;
const eachOf = (apart: number) => 2 * Math.max(2, Math.round(LIGHTS / apart / 2));

/** One string from here to there, a bulb every other character. */
export function string(
  stage: Stage,
  x: number,
  y: number,
  toX: number,
  toY: number,
  { night, own, out, make = 0, shows = 0, on = 0, reach = 0 }: Bulbs,
) {
  const { wide, tall, time } = stage;
  const dx = toX - x,
    dy = toY - y;
  if (!stage.sees(x + dx / 2, y + dy / 2, (Math.abs(dx) + Math.abs(dy)) / 2 + reach)) return;
  const count = Math.max(1, Math.round(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall)));
  const lit = !out && night > 0.3;
  const rule = lit ? on | On.lit : on;
  const lean = leanOf(dx, dy);
  // A light on the ground for every few m of it.
  const each = eachOf(Math.hypot(dx, dy) / count);
  for (let i = 0; i <= count; i++) {
    const px = x + (dx * i) / count,
      py = y + (dy * i) / count;
    const k = i >> 1;
    if (i & 1) {
      if (wide < FAR) stage.mark(px, py, lean, lit ? CORDS[make]![k & 3]! : CORD, rule);
      continue;
    }
    const bright = shows > 0.3 ? 3 : brightOf(time, make, own, k);
    const color = out ? DARK : lit ? RUNS[make]![k & 3]![bright]! : MAKES[make]![k & 3]!;
    stage.mark(px, py, lit ? BULB[bright]! : k % 3 ? '.' : 'o', color, rule);
    if (lit && reach && i % each === 2)
      shine(stage, px, py, reach, MAKES[make]![k & 3]!, (0.6 + 0.4 * shows) * night);
  }
}
/** Which of its brightnesses the `k`th bulb of a string is at. */
function brightOf(time: number, make: number, own: number, k: number) {
  const turn = (k - Math.floor(time * (make ? 2.4 : 1.6)) - own) & 3;
  if (turn === 0) return 3;
  if (make) return turn === 3 ? 1 : 2;
  return Math.sin(time * 1.2 + own) > -0.3 ? 2 : 1;
}
/** One bulb for all of a string, from so far that it takes a character or two. */
export function bulb(stage: Stage, x: number, y: number, make: number, own: number, shows: number) {
  const bright = shows > 0.3 ? 3 : brightOf(stage.time, make, own, own >> 1);
  stage.mark(x, y, BULB[bright]!, RUNS[make]![own & 3]![bright]!, On.lit);
}

/** Bulbs all along the edge of a roof, whose corners `path` has: x and y of each. */
export function round(
  stage: Stage,
  path: readonly number[],
  own: number,
  shows: number,
  night: number,
) {
  const { wide, tall, time } = stage;
  const make = own & 3;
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
      const bright = shows > 0.3 ? 3 : brightOf(time, make, own, k);
      stage.mark(
        x + (dx * i) / count,
        y + (dy * i) / count,
        BULB[bright]!,
        RUNS[make]![k & 3]![bright]!,
        On.lit,
      );
      if (k % each === 2) shine(stage, x + (dx * i) / count, y + (dy * i) / count, 3.5 + wide / 2, MAKES[make]![k & 3]!, (0.5 + 0.4 * shows) * night); // prettier-ignore
    }
  }
}

const GOLDEN = 2.399963;
/** A crown of a plaza's tree with bulbs all over it, which twinkle, and a ring of them at its edge. */
export function canopy(
  stage: Stage,
  x: number,
  y: number,
  radius: number,
  { night, own, out, shows = 0 }: Bulbs,
) {
  if (!stage.sees(x, y, radius + 6)) return;
  const { wide, tall, time } = stage;
  const lit = !out && night > 0.3;
  const on = lit ? On.over | On.lit : On.over;
  if (lit) shine(stage, x, y, radius + 5, own % 2 ? WARM : GOLD, (0.4 + 0.3 * shows) * night);
  // As many as leave the leaves between them to be seen.
  const count = Math.min(90, Math.floor((Math.PI * radius * radius) / (5.5 * wide * tall)));
  for (let i = 0; i < count; i++) {
    const far = Math.sqrt((i + 0.5) / count) * radius * 0.97;
    const turn = i * GOLDEN + own;
    const twinkle = stage.dice(own * 128 + i, Math.floor(time * 0.9 + stage.dice(i, 14)));
    const bright = shows > 0.3 ? 3 : twinkle < 0.3 ? 0 : twinkle < 0.75 ? 2 : 3;
    const color = out ? DARK : lit ? RUNS[own & 3]![i & 3]![bright]! : MAKES[own & 3]![i & 3]!;
    stage.mark(x + Math.cos(turn) * far, y + Math.sin(turn) * far, lit ? BULB[bright]! : i % 3 ? '.' : 'o', color, on); // prettier-ignore
  }
}
