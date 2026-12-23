/**
 * Lightning over a scene: now and then the clouds light up, and for a blink all of the town with
 * them, one side of it more. Never twice within 4 s, and not for visitors who want no motion.
 */
import type { Ink, Stage } from './stage';

/** Seconds from one to the next, and how much later than that one can come. */
const EVERY = 7;
const LATE = 2.6;
/** How fast it is there, and how long it takes to die down, s. */
const STRIKES = 0.07;
const LASTS = 0.75;
/** How much of its light all of the town gets, and one side of it on top of that. */
const EVEN = 0.16,
  ASIDE = 0.3;
const SKY: Ink = 0xa8c0ff;

/** Lets the sky light up, if it is time for that. */
export function lightning(stage: Stage, time: number, seed: number) {
  if (stage.still) return;
  const n = Math.floor(time / EVERY);
  const own = seed * 64 + n;
  // Not in the first second: the eye has to find its way first.
  const since = time - n * EVERY - 1.6 - stage.dice(own, 51) * LATE;
  if (since < 0 || since > LASTS) return;
  const bright = since < STRIKES ? since / STRIKES : (1 - (since - STRIKES) / (LASTS - STRIKES)) ** 2; // prettier-ignore
  const { cols, rows, light } = stage;
  const [x, y] = [stage.dice(own, 52), 0.7 * stage.dice(own, 53)];
  const [r, g, b] = [SKY >> 16, (SKY >> 8) & 255, SKY & 255];
  for (let row = 0, i = 0; row < rows; row++)
    for (let col = 0; col < cols; col++, i += 4) {
      const [dx, dy] = [col / cols - x, row / rows - y];
      const share = bright * (EVEN + ASIDE / (1 + 9 * (dx * dx + dy * dy)));
      light[i] = light[i]! + r * share;
      light[i + 1] = light[i + 1]! + g * share;
      light[i + 2] = light[i + 2]! + b * share;
      light[i + 3] = light[i + 3]! + (255 - light[i + 3]!) * share;
    }
}
