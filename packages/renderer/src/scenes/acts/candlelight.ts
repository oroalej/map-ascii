import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { evenly } from '../noise';
import { clamp, ease, mix, On, type Ink, type Route, type Stage } from '../stage';
import { awayFrom, streak } from '../water';

const FLAME: Ink = 0xffc458,
  HEART: Ink = 0xfffbe0,
  GLOW: Ink = 0xff9438,
  WAX: Ink = 0xd8a860;
/** People in the dark, before anybody's candle is lit, and what they wear. */
const DARK: Ink = 0x272c3a;
const SHIRTS: readonly Ink[] = [0xf4f0e4, 0xf2c95a, 0xe07a60, 0x86aede, 0xe098b8, 0x8fc48a];
const SKIN: Ink = 0xc47c50;
/** How far people stand from each other along a bank, and one row behind the other, characters. */
const APART = 5,
  BEHIND = 2.2;
/** How many rows of them there are on each bank. */
const RANKS = 3;
/** How long a candle takes to burn up, s. */
const KINDLES = 0.6;
/** How far a candle on the water drifts, m a second. */
const DRIFTS = 0.7;
/** How much of its width a river has left at low water. */
const LOW = 0.44;
const MUD: Ink = 0xb08850,
  WET: Ink = 0xe0d0b0;

/** A character of its own for each lick of a flame. */
const lickOf = (stage: Stage, own: number) => {
  const lick = stage.dice(own, 900 + (stage.beat(5, stage.dice(own, 91)) & 255));
  return [lick < 0.6 ? '*' : '^', mix(FLAME, HEART, 0.35 + 0.65 * lick)] as const;
};

/** A river in the dark between two crowds with candles, and candles that drift on it. */
export const candlelight: Act<'candlelight'> = (stage, act, time, seed) => {
  const route = stage.route(act.river);
  if (act.tide) shoals(stage, act, act.tide, time);
  for (const side of [-1, 1]) bank(stage, route, act, side, time, seed);
  adrift(stage, route, act, time, seed);
};

/** The mud of a river at low water, which goes under as the tide comes in for `tide` s. */
function shoals(
  stage: Stage,
  { river, width }: SceneActOf<'candlelight'>,
  tide: number,
  time: number,
) {
  // prettier-ignore
  const { cols, rows, wide } = stage;
  const half = (width / 2) * (LOW + (1.35 - LOW) * ease(0, tide, time));
  if (half > width * 0.66) return;
  const away = evenly(cols, rows, awayFrom(stage, river));
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const dry = away(col, row) + (stage.grain(col, row, 92) - 0.5) * wide * 2.5 - half;
      if (dry < 0 || dry > width) continue;
      const grain = stage.grain(col, row, 93);
      // The water's edge glistens.
      if (dry < wide * 1.6) stage.set(col, row, grain < 0.5 ? '~' : '=', WET, On.water);
      else stage.set(col, row, '.:%.,:o '[Math.floor(grain * 7.99)]!, mix(MUD, 0, 0.45 * stage.grain(col, row, 94)), On.water); // prettier-ignore
    }
}

/** People close to each other on one side of it, one candle lit from the other down the river. */
function bank(
  stage: Stage,
  route: Route,
  { width, seconds }: SceneActOf<'candlelight'>,
  side: number,
  time: number,
  seed: number,
) {
  const { wide, tall } = stage;
  const each = APART * wide;
  const count = Math.ceil(route.length / each);
  // Whoever is further down the screen stands in front.
  for (let k = 0; k < RANKS; k++) {
    const rank = side < 0 ? RANKS - 1 - k : k;
    for (let n = 0; n < count; n++) {
      const own = seed * 4096 + (side < 0 ? 2048 : 0) + rank * 512 + n;
      const at = (n + (rank % 2) / 2 + 0.5 * stage.dice(own, 95)) * each;
      const { x, y, angle } = route.after(at);
      const out = side * (width / 2 + (1 + rank * BEHIND + 0.8 * stage.dice(own, 96)) * tall * 0.8);
      const [px, py] = [x - Math.sin(angle) * out, y + Math.cos(angle) * out];
      if (!stage.sees(px, py, tall * 9)) continue;
      const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
      const turn = (0.8 * at) / route.length + 0.2 * stage.dice(own, 97);
      const lit = ease(0, KINDLES, time - turn * seconds);
      // Those at the water on the far side shine back from it.
      if (side < 0 && !rank && lit) streak(stage, col + 1, row + 2, 10, FLAME, own);
      holder(stage, col, row, own, lit);
    }
  }
}

/** Somebody with a candle in both hands, whose face it lights. */
function holder(stage: Stage, col: number, row: number, own: number, lit: number) {
  const ashore = On.land | On.roofs;
  const shirt = SHIRTS[Math.floor(stage.dice(own, 98) * SHIRTS.length)]!;
  const cloth = mix(DARK, shirt, 0.42 * lit);
  stage.clear(col - 1, row - 1, ashore);
  stage.clear(col + 1, row - 1, ashore);
  stage.set(col, row - 1, '@', mix(DARK, SKIN, lit * 0.95), ashore | On.lit);
  stage.set(col - 1, row, '(', cloth, ashore | On.lit);
  stage.set(col, row, '#', cloth, ashore | On.lit);
  stage.set(col + 1, row, 'i', mix(DARK, WAX, lit), ashore | On.lit);
  if (lit < 0.3) return;
  const [glyph, ink] = lickOf(stage, own);
  stage.set(col + 1, row - 1, glyph, ink, ashore | On.lit);
  stage.glow((col + 1.5) * stage.wide, (row - 0.5) * stage.tall, stage.wide * 6.5, GLOW, 0.5 * lit);
}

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
    const out = (((n * 0.754878) % 1) - 0.5) * width * 0.86 + Math.sin(time * 0.35 + own) * wide;
    const [px, py] = [x - Math.sin(angle) * out, y + Math.cos(angle) * out];
    if (!stage.sees(px, py, tall * 6)) continue;
    const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
    const [glyph, ink] = lickOf(stage, own);
    stage.glow(px, py, wide * 8, GLOW, 0.42 * lit);
    streak(stage, col, row + 1, 6, ink, own);
    stage.set(col, row - 1, glyph, mix(DARK, ink, lit), On.water | On.lit);
    ['\\', '#', '/'].forEach(
      (piece, i) =>
      stage.set(col - 1 + i, row, piece, mix(DARK, i === 1 ? FLAME : 0x9fd070, clamp(lit)), On.water | On.lit), // prettier-ignore
    );
  }
}
