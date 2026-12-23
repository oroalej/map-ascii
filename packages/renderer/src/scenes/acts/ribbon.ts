import type { ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { person } from '../people';
import { lighten, sprite } from '../sprite';
import { clamp, dimmed, ease, mix, On, type Ink, type Plan, type Stage } from '../stage';

const SATIN: Ink = 0xf0304a,
  SHADE: Ink = 0x7a1228,
  GOLD: Ink = 0xffd060;
/** Rows that it is broad, that it hangs through in the middle, and from the ground to where it hangs. */
const BROAD = 3,
  SAGS = 3,
  POST = 6;
/** Seconds until its ends have fallen, and what share of their length they lie along the ground then. */
const FALLS = 1.1,
  LIES = 0.42;
/** Seconds the shears take to close, and until they are put away. */
const CLOSES = 0.5,
  AWAY = 1.6;
/** How fast the news goes round, m/s, how broad its ring of light is, m, and for how long, s. */
const NEWS = 34,
  RING = 9,
  SPREADS = 6;

const BOW: Plan = {
  glyphs: [' .=#=. .=#=. ', '(#%%##@##%%#)', " '=#=/#\\=#=' ", '    /#/ \\#\\   '],
  parts: [' lllll lllll ', 'lsddslgsddsll', ' sssssgsssss ', '    sss sss   '],
  inks: { l: mix(SATIN, 0xffffff, 0.3), s: SATIN, d: dimmed(SATIN, 0.4), g: GOLD },
};
/** Large shears for everybody to see, held from above: open, half closed and closed. */
const SHEARS: readonly Plan[] = [
  [
    ' .###.   .###. ',
    ' #___#   #___# ',
    " '###.\\_/.###' ",
    '      \\X/      ',
    '     ##_##     ',
    '    ##___##    ',
    '   ##_____##   ',
    '  ##_______##  ',
  ],
  [
    '  .###._.###.  ',
    '  #___#_#___#  ',
    "  '###.X.###'  ",
    '      XXX      ',
    '     ##_##     ',
    '     ##_##     ',
    '    ##___##    ',
    '    #_____#    ',
  ],
  [
    '  .###._.###.  ',
    '  #___#_#___#  ',
    "  '###.X.###'  ",
    '      #X#      ',
    '      ###      ',
    '      ###      ',
    '      ###      ',
    '       V       ',
  ],
].map((glyphs) => ({
  glyphs,
  // Its handles, and its blades from the pin on.
  parts: glyphs.map((line, row) => line.replace(/[^ _]/g, row < 3 ? 'h' : 'b')),
  inks: { h: 0xffc04a, b: 0xeaf2ff },
}));

/** Those who cut it, side by side behind it, and clap when it is done. */
function cutters(
  stage: Stage,
  who: readonly ScenePerson[],
  [x, y]: readonly [number, number],
  done: boolean,
  seed: number,
) {
  who.forEach((one, n) => {
    const off = n - (who.length - 1) / 2;
    // Room for the shears between the two in the middle.
    const across = off * 9 + Math.sign(off) * 4;
    person(
      stage,
      one,
      seed * 64 + n,
      x + across * stage.wide,
      y,
      Math.PI / 2,
      done ? { does: 'claps' } : { stands: Math.abs(off) < 1 ? 9 : 0 },
    );
  });
}

/** Light that runs out over the ground from where it was cut. */
function news(stage: Stage, x: number, y: number, since: number) {
  const reach = NEWS * since;
  const share = 0.75 * (1 - since / SPREADS);
  for (let row = 0; row < stage.rows; row++)
    for (let col = 0; col < stage.cols; col++) {
      const off = Math.hypot((col + 0.5) * stage.wide - x, (row + 0.5) * stage.tall - y) - reach;
      if (off > 0 || off < -RING * 3) continue;
      lighten(stage, col, row, 0xfff0b8, share * (off > -RING ? 1 : 1 + (off + RING) / (2 * RING)));
    }
}

export const ribbon: Act<'ribbon'> = (stage, act, time, seed) => {
  const { line, who, holds } = act;
  const { wide, tall } = stage;
  const [from, to] = [stage.spot(line[0]!), stage.spot(line.at(-1)!)];
  const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const since = time - holds;
  if (since > 0 && since < SPREADS) news(stage, x, y, since);
  cutters(stage, who, [x, y - tall * 4], since > 0.3, seed);

  const steps = Math.ceil(Math.hypot((to[0] - from[0]) / wide, (to[1] - from[1]) / tall)) * 2;
  const fallen = ease(0, 1, clamp(since / FALLS) ** 2);
  for (const [end, other] of [
    [from, to],
    [to, from],
  ] as const)
    for (let i = steps / 2; i >= 0; i--) {
      const s = i / steps;
      // It hangs in a bow; cut, each half drops, and lies in curls by its own post.
      const hung = SAGS * 4 * s * (1 - s) + 0.35 * Math.sin(s * 14 - time * 1.6) * s;
      const shrunk = 1 - (1 - LIES) * fallen * clamp(s * 6);
      const lies = POST - BROAD + 1.1 * Math.sin(s * 34 + seed);
      const down = hung + (lies - hung) * fallen * clamp(s * 9);
      const px = end[0] + (other[0] - end[0]) * s * shrunk,
        py = end[1] + (other[1] - end[1]) * s * shrunk + down * tall;
      const fold =
        0.5 + 0.5 * Math.sin(s * 46 - (since > 0 ? 0 : time * 2.2) + (end === to ? 2 : 0));
      const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
      const shines = fold > 0.72;
      const ink = mix(mix(SHADE, SATIN, clamp(fold * 1.6)), 0xffffff, shines ? 0.35 : 0);
      for (let k = 0; k < BROAD; k++)
        stage.set(col, row + k, shines ? '=' : fold > 0.3 ? '#' : '%', ink);
      if (fallen) continue;
      for (const k of [-1, BROAD]) if (!stage.taken(col, row + k)) stage.clear(col, row + k);
    }
  for (const [px, py] of [from, to]) {
    const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
    for (let k = -1; k < POST; k++) stage.set(col, row + k, 'H', k < 1 ? GOLD : 0xc8ccd8);
    sprite(stage, BOW, col - 6, row - 1, 0);
  }

  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall) + SAGS];
  if (since < AWAY) {
    const shut = clamp((since + CLOSES) / CLOSES);
    // It is lifted out of the way again.
    const up = Math.round(4 * ease(0.7, AWAY, since));
    sprite(stage, SHEARS[Math.round(shut * (SHEARS.length - 1))]!, col - 7, row - 4 - up);
  }
  if (since < 0 || since > 0.5) return;
  for (let n = 0; n < 12; n++) {
    const [turn, out] = [(n / 12) * Math.PI * 2, 2 + since * 16 * (0.6 + 0.4 * (n & 1))];
    stage.set(
      Math.round(col + Math.cos(turn) * out * 1.6),
      Math.round(row + Math.sin(turn) * out * 0.8),
      n & 1 ? '*' : '+',
      mix(0xffffff, GOLD, since * 2),
      On.lit,
    );
  }
};
