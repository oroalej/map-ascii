/**
 * Strings of bulbs: across the streets, along the eaves, on the plazas' paths and over the crowns of
 * their trees. Some are warm white and breathe; on the others the colors run after each other.
 */
import { dimmed, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';

/** What colors come after each other on a string: warm white, all of them, or two. */
const MAKES: readonly (readonly Ink[])[] = [
  [WARM, WARM, WARM, WARM],
  [RED, GOLD, GREEN, 0x5aa8ff],
  [RED, WHITE, RED, GOLD],
  [GREEN, GOLD, GREEN, RED],
];
/** Each bulb's brightness as the light runs past it, its own white in the middle. */
const steps = (ink: Ink) => [dimmed(ink, 0.55), dimmed(ink, 0.3), ink, mix(ink, 0xffffff, 0.55)];
const RUNS = MAKES.map((make) => make.map(steps));
/** What a bulb looks like, by how bright it is. */
const BULB = '..**';
const CORD: Ink = 0x6a6450,
  DARK: Ink = 0x7a7f88;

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

/** One string from here to there, a bulb every other character. */
export function string(
  stage: Stage,
  from: readonly [number, number],
  to: readonly [number, number],
  { night, own, out, make = 0, shows = 0, on = 0, reach = 0 }: Bulbs,
) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  if (!stage.sees((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, Math.hypot(dx, dy) / 2 + reach)) return; // prettier-ignore
  const { wide, tall, time } = stage;
  const count = Math.max(1, Math.round(Math.max(Math.abs(dx) / wide, Math.abs(dy) / tall)));
  const lean = leanOf(dx, dy);
  const lit = !out && night > 0.3;
  const run = Math.floor(time * (make ? 2.4 : 1.6) * (1 + shows)) + own;
  const breath = Math.sin(time * 1.2 + own) > -0.3 ? 1 : 0;
  for (let i = 0; i <= count; i++) {
    const [x, y] = [from[0] + (dx * i) / count, from[1] + (dy * i) / count];
    const bulb = !(i & 1);
    if (!bulb) {
      if (wide < 2.4) stage.mark(x, y, lean, CORD, on);
      continue;
    }
    const k = i >> 1;
    const turn = (((k - run) % 4) + 4) % 4;
    const bright = shows > 0.3 ? 3 : make ? (turn === 0 ? 3 : turn === 3 ? 1 : 2) : turn === 0 ? 3 : 1 + breath; // prettier-ignore
    const color = out ? DARK : lit ? RUNS[make]![k & 3]![bright]! : MAKES[make]![k & 3]!;
    stage.mark(x, y, lit ? BULB[bright]! : 'o', color, lit ? on | On.lit : on);
    if (lit && reach && k % 3 === 1)
      shine(stage, x, y, reach, MAKES[make]![k & 3]!, (0.5 + 0.4 * shows) * night);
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
    stage.mark(x + Math.cos(turn) * far, y + Math.sin(turn) * far, lit ? BULB[bright]! : 'o', color, on); // prettier-ignore
  }
}
