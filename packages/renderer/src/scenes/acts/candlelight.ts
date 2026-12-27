import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { flame, isGone, roomOf } from '../people';
import { shouldered } from '../ranks';
import { ease, mix, On, type Ink, type Route, type Stage } from '../stage';

/** The light of a candle on the water, and how far it reaches, m. */
const GLOW: Ink = 0xff9438,
  SHINES = 3.5;
/** How many rows of them there are on each bank. */
const RANKS = 5;
/** How long a candle takes to burn up, s. */
const KINDLES = 0.6;
/** How far a candle on the water drifts, m a second. */
const DRIFTS = 0.7;
/** How far out from the bank the candles there glimmer on the water, m, and in how many streaks. */
const GLIMMERS = 7,
  STREAKS = 3;

/** A river in the dark between two crowds with candles, and candles that drift on it. */
export const candlelight: Act<'candlelight'> = (stage, act, time, seed) => {
  const route = stage.route(act.river);
  for (const side of [-1, 1]) bank(stage, route, act, side, time, seed);
  adrift(stage, route, act, time, seed);
};

/** People close to each other on one side of it, one candle lit from the other down the river. */
function bank(
  stage: Stage,
  route: Route,
  { width, seconds }: SceneActOf<'candlelight'>,
  side: number,
  time: number,
  seed: number,
) {
  if (isGone(stage)) return;
  // Shoulder to shoulder, whichever way the river runs.
  const [across, down] = roomOf(stage);
  const each = across * 0.8;
  const count = Math.ceil(route.length / each);
  // Whoever is further down the screen stands in front.
  for (let k = 0; k < RANKS; k++) {
    const rank = side < 0 ? RANKS - 1 - k : k;
    for (let n = 0; n < count; n++) {
      const own = seed * 4096 + (side < 0 ? 2048 : 0) + rank * 512 + n;
      const at = (n + (rank % 2) / 2 + 0.5 * stage.dice(own, 95)) * each;
      const { x, y, angle } = route.after(at);
      const out = side * (width / 2 + (0.6 + rank + 0.4 * stage.dice(own, 96)) * down);
      const [px, py] = [x - Math.sin(angle) * out, y + Math.cos(angle) * out];
      if (!stage.sees(px, py, across * 2)) continue;
      const turn = (0.8 * at) / route.length + 0.2 * stage.dice(own, 97);
      const lit = time > turn * seconds;
      // The first rank's candles lie on the water before them.
      if (lit && !rank) glimmer(stage, x, y, angle, side * (width / 2), own);
      watcher(stage, own, px, py, angle - (side * Math.PI) / 2, lit);
    }
  }
}

/** What they wear, and the brown that the dark and the light of candles make of it. */
const SHIRTS: readonly Ink[] = [0xffffff, 0xe8604a, 0x6f9ae0, 0xf2d24a, 0x7fc07a, 0xf08fb0],
  DUSK: Ink = 0x6a3c1c;
/** How far a candle in a hand shines, m. */
const HELD = 3;
/** One of them, who looks over the water behind a candle: from the dark only that is bright. */
function watcher(stage: Stage, own: number, x: number, y: number, angle: number, lit: boolean) {
  const shirt = SHIRTS[Math.floor(stage.dice(own, 90) * SHIRTS.length)]!;
  const on = On.land;
  const coat = mix(shirt, DUSK, lit ? 0.45 : 0.8);
  shouldered(stage, [coat, coat, lit ? 0xc89058 : 0x5a4030], x, y, '##', on);
  if (!lit) return;
  stage.glow(x, y, HELD, GLOW, 0.3 + 0.06 * Math.sin(stage.time * 7 + own));
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  // Right before them.
  if (Math.abs(Math.cos(angle)) > 0.7)
    flame(stage, own, col + 2 * Math.sign(Math.cos(angle)), row, on);
  else flame(stage, own, col, row + Math.sign(Math.sin(angle)), on);
}

/** What the ripples leave of a candle's light, thinner the further out from the bank at `edge`. */
function glimmer(stage: Stage, x: number, y: number, angle: number, edge: number, own: number) {
  for (let i = 0; i < STREAKS; i++) {
    const old = stage.time * 0.7 + stage.dice(own * 4 + i, 98);
    const share = stage.dice(own * 4 + i + Math.floor(old) * 131, 99) ** 1.6;
    // Each streak comes and goes.
    const bright = Math.sin((old % 1) * Math.PI) * (1 - share);
    if (bright < 0.12) continue;
    const out = edge - Math.sign(edge) * share * GLIMMERS;
    const [px, py] = [x - Math.sin(angle) * out, y + Math.cos(angle) * out];
    stage.mark(
      px,
      py,
      bright > 0.5 ? '=' : '~',
      mix(0x6a3410, 0xffc060, bright),
      On.water | On.lit,
    );
  }
}

/** From how many m a character on one no longer sees the cup of leaves round a candle. */
const CUP = 0.5;
/** Candles in cups of leaves, that go down the river with what current there is. */
function adrift(
  stage: Stage,
  route: Route,
  { width, seconds, floats }: SceneActOf<'candlelight'>,
  time: number,
  seed: number,
) {
  const { wide, tall } = stage;
  for (let n = 0; n < floats; n++) {
    const own = seed * 4096 + 1024 + n;
    // One after another is put on the water.
    const lit = ease(0, KINDLES * 2, time - seconds * (0.35 + 0.65 * (n / floats)));
    if (lit <= 0) continue;
    // By the golden ratio they keep their distance.
    const at = (n * 0.618034 + stage.dice(own, 101) * 0.04) % 1;
    const gone = (((at * route.length - time * DRIFTS) % route.length) + route.length) % route.length; // prettier-ignore
    const { x, y, angle } = route.after(gone);
    const out = (((n * 0.754878) % 1) - 0.5) * width * 0.86 + Math.sin(time * 0.35 + own);
    const [px, py] = [x - Math.sin(angle) * out, y + Math.cos(angle) * out];
    if (!stage.sees(px, py, SHINES)) continue;
    const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
    stage.glow(px, py, SHINES, GLOW, 0.42 * lit);
    if (wide < CUP) for (const side of [-1, 1]) stage.set(col + side, row, '()'[side < 0 ? 0 : 1]!, 0x9fd070, On.water); // prettier-ignore
    flame(stage, own, col, row, On.water);
  }
}
