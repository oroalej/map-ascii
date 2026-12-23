/**
 * Lightning over a scene: now and then, and soft. The clouds light up on one side of the town, with
 * a forked bolt in the middle of it, and fade: never two in `EVERY` seconds, and none for visitors
 * who want no motion.
 */
import { mix, On, type Ink, type Stage } from './stage';

/** Seconds from one to the next, and how much later than that one can come. */
const EVERY = 9;
const LATE = 3.5;
/** How long the sky takes to light up and to go dark again, s, and the bolt is seen. */
const LASTS = 1.1;
const BOLT = 0.4;
/** How far its light reaches, as a share of the screen. */
const REACH = 0.62;
const SKY: Ink = 0x9ab4ff,
  CORE: Ink = 0xfffbe0;

/** Lets the sky light up, if it is time for that; from above the clouds one sees no `bolt`. */
export function lightning(stage: Stage, time: number, seed: number, bolt = true) {
  if (stage.still) return;
  const n = Math.floor(time / EVERY);
  const own = seed * 64 + n;
  // Not in the first second: the eye has to find its way first.
  const since = time - n * EVERY - 1.6 - stage.dice(own, 51) * LATE;
  if (since < 0 || since > LASTS) return;
  const share = since / LASTS;
  const bright = Math.sin(Math.PI * Math.sqrt(share)) ** 2;
  const { width, height } = stage;
  const [x, y] = [width * (0.12 + 0.5 * stage.dice(own, 52)), height * (0.1 + 0.25 * stage.dice(own, 53))]; // prettier-ignore
  stage.glow(x, y, width * REACH, SKY, 0.34 * bright);
  if (!bolt || since > BOLT) return;
  // It fades as it stands there; it never flickers.
  const ink = mix(CORE, 0x7088d0, since / BOLT);
  fork(stage, [x, y], [0.25 - 0.5 * stage.dice(own, 54), 1], 16, own, ink);
}

/** A crooked line down the screen of so many turns, with a branch or two. */
function fork(
  stage: Stage,
  from: readonly [number, number],
  [dx, dy]: readonly [number, number],
  turns: number,
  own: number,
  ink: Ink,
  main = true,
) {
  let [x, y] = from;
  for (let i = 0; i < turns; i++) {
    const side = (stage.dice(own * 32 + i, 55) - 0.5) * 3.4;
    const [toX, toY] = [x + (dx + side) * stage.tall * 1.3, y + dy * stage.tall * 2];
    // Two characters thick and dense, or it is lost among the streaks of rain.
    if (main)
      stage.line([x + stage.wide, y], [toX + stage.wide, toY], ink, { glyph: '#', on: On.lit });
    stage.line([x, y], [toX, toY], ink, { glyph: main ? '@' : '%', on: On.lit });
    if (main && (i === 4 || i === 9)) {
      const aside = side > 0 ? -1.5 : 1.5;
      fork(stage, [toX, toY], [aside, 0.75], 6, own + i, mix(ink, SKY, 0.45), false);
    }
    [x, y] = [toX, toY];
  }
}
