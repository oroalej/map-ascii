import type { SceneMarchers } from '@atlas/shared';
import type { Act } from '../act';
import { darken } from '../sprite';
import { clamp, mix, On, type Ink, type Stage } from '../stage';
import { marched } from './walk';

/** They go at so many m a second, all of them with two steps a second. */
const STROLL = 3,
  TEMPO = 2;
/**
 * How each kind of group marches: so many abreast in so many ranks, with so many columns and rows
 * to each of them. Whoever swings something needs more room.
 */
const RANKS: Readonly<
  Record<SceneMarchers, { abreast: number; ranks: number; cols: number; rows: number }>
> = {
  cadets: { abreast: 5, ranks: 4, cols: 4, rows: 2 },
  drums: { abreast: 4, ranks: 3, cols: 5, rows: 2 },
  lyres: { abreast: 4, ranks: 3, cols: 5, rows: 2 },
  majorettes: { abreast: 3, ranks: 3, cols: 7, rows: 4 },
};
/** How much darker the streets round them get, 0-1, so that their colors stand out. */
const DIMMED = 0.35;
/** Rows from one rank to the next, and ranks left free ahead of a group for its flag, and behind. */
const RANK = 2,
  AHEAD = 3,
  AFTER = 2;

/** What a group wears: coat, legs or skirt, and cap. */
type Colors = readonly [coat: Ink, legs: Ink, cap: Ink];
const CADETS: readonly Colors[] = [
  [0xe8bc60, 0xc09848, 0xfff0b8],
  [0xf4f6fa, 0x6f8fe8, 0xffffff],
  [0x84c060, 0x6f9c4c, 0xc8f0a0],
  [0x7094ff, 0xd4dae4, 0xf4f6fa],
];
const PLAYERS: readonly Colors[] = [
  [0xf0503c, 0xf4f0e4, 0xffd24a],
  [0x4f8ff0, 0xf4f6fa, 0xffd24a],
  [0x3fb87a, 0xf4f0e4, 0xffe9a8],
  [0xb070e8, 0xf4f0e4, 0xffd24a],
  [0xffa030, 0x5f7fe0, 0xffffff],
];
const SKIN: Ink = 0xe8a878,
  GOLD: Ink = 0xffc83c,
  WHITE: Ink = 0xffffff;

/** One of them: where they are on the screen, their group and what they wear. */
type Marcher = { kind: SceneMarchers | 'flag'; col: number; row: number; n: number; wears: Colors };

/** Groups of schools in ranks, one behind the other for as long as one looks on. */
export const parade: Act<'parade'> = (
  stage,
  { path, groups, speed = STROLL, start = 0 },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length) return;
  const { wide, tall } = stage;
  const middle = route.after(route.length / 2);
  darken(stage, middle.x, middle.y, route.length / 2, DIMMED);
  const behind = RANK * tall;
  /** How many ranks further back each group begins than the one before it. */
  const deep = groups.map((kind) => (RANKS[kind].ranks * RANKS[kind].rows) / RANK + AHEAD + AFTER);
  const round = deep.reduce((all, one) => all + one, 0);
  const lead = start + time * speed;
  const all: Marcher[] = [];
  const add = (kind: Marcher['kind'], rank: number, out: number, n: number, wears: Colors) => {
    const gone = lead - rank * behind;
    if (gone < 0 || gone > route.length) return;
    const { x, y, angle } = marched(stage, route, gone, behind);
    const { cols, rows } = RANKS[kind === 'flag' ? 'cadets' : kind];
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const aside = out * (Math.abs(sin) * wide * cols + Math.abs(cos) * tall * rows);
    const [px, py] = [x - sin * aside, y + cos * aside];
    if (!stage.sees(px, py, wide * 6)) return;
    all.push({ kind, col: Math.floor(px / wide), row: Math.floor(py / tall), n, wears });
  };

  // Those who have left the path at its end need no look any more.
  const past = Math.max(0, Math.floor((lead - route.length) / behind / round) - 1);
  let rank = past * round;
  for (let k = past * groups.length; rank * behind <= lead; k++) {
    const kind = groups[k % groups.length]!;
    const { abreast, ranks, rows } = RANKS[kind];
    const own = seed * 1024 + k;
    const palette = kind === 'cadets' ? CADETS : PLAYERS;
    // Never the same as the group of its kind before it.
    const wears = palette[(k + Math.floor(stage.dice(own >> 2, 1) * 2)) % palette.length]!;
    add('flag', rank, 0, own, wears);
    for (let n = 0; n < abreast * ranks; n++) {
      const back = AHEAD + (Math.floor(n / abreast) * rows) / RANK;
      add(kind, rank + back, (n % abreast) - (abreast - 1) / 2, n, wears);
    }
    rank += deep[k % groups.length]!;
  }

  // Nothing of the street shows between them, or they'd be lost in it.
  for (const { kind, col, row } of all) {
    const [side, high, low] = kind === 'majorettes' ? [5, 3, 3] : [3, 2, 2];
    for (let down = -high; down <= low; down++)
      for (let out = -side; out <= side; out++) stage.clear(col + out, row + down);
  }
  // Whoever is further down the screen is nearer to us, and hides the legs of those behind.
  for (const one of all.sort((a, b) => a.row - b.row)) march(stage, one);
};

/** Three characters in a row round a middle. */
function row3(
  stage: Stage,
  col: number,
  row: number,
  glyphs: string,
  inks: readonly Ink[],
  on = 0,
) {
  for (let i = 0; i < 3; i++) {
    if (glyphs[i] === ' ') stage.clear(col - 1 + i, row, on);
    else stage.set(col - 1 + i, row, glyphs[i]!, inks[i]!, on);
  }
}

/** Upright and from the front, for so a coat, a drum and a baton can be told from each other. */
function march(stage: Stage, { kind, col, row, n, wears: [coat, legs, cap] }: Marcher) {
  const beat = stage.beat(TEMPO);
  const step = beat & 1;
  const dark = mix(coat, 0, 0.22);
  if (kind === 'majorettes') return majorette(stage, col, row, [coat, legs, cap], step);
  row3(stage, col, row - 1, ' O ', [coat, cap, coat]);
  row3(stage, col, row + 1, step ? 'H "' : '" H', [legs, legs, legs]);
  switch (kind) {
    case 'flag': {
      row3(stage, col, row, '/#/', [coat, coat, SKIN]);
      // It streams back from a pole as tall as two of them.
      for (let up = 0; up < 5; up++) stage.set(col + 2, row - up, '|', 0xf0e4c0, On.lit);
      for (let i = 0; i < 6; i++) {
        const wave = Math.sin(stage.time * 5 - i * 0.9 + n);
        for (let down = 0; down < 2; down++)
          stage.set(col + 3 + i, row - 4 + down, wave > 0.5 ? '~' : '#', mix(down ? cap : coat, wave > 0 ? WHITE : 0, Math.abs(wave) * 0.25), On.lit); // prettier-ignore
      }
      return;
    }
    case 'cadets':
      // White gloves, all of them on the same side at once.
      return row3(stage, col, row, step ? "##'" : "'##", step ? [dark, coat, WHITE] : [WHITE, coat, dark]); // prettier-ignore
    case 'drums': {
      row3(stage, col, row, '(#)', [coat, WHITE, coat], On.lit);
      const stick = (stage.beat(8) + n) & 1 ? -1 : 1;
      stage.set(col + stick, row - 1, stick < 0 ? '\\' : '/', WHITE, On.lit);
      return;
    }
    case 'lyres': {
      row3(stage, col, row, '/#|', [dark, coat, GOLD]);
      // A run of notes goes through their ranks.
      const rings = (stage.beat(6) + n * 5) % 12 === 0;
      stage.set(col + 1, row - 1, 'U', rings ? WHITE : GOLD, On.lit);
      if (rings) stage.set(col + 1, row - 2, '*', 0xfff0b0, On.lit);
    }
  }
}

/** A baton's middle and its two ends, by eighths of a turn. */
const TURNS = [
  ['-', 1, 0],
  ['\\', 1, 1],
  ['|', 0, 1],
  ['/', 1, -1],
] as const;
/** How often they throw them, s, how long they are in the air, and how many rows they go up. */
const THROWS = 4,
  FLIGHT = 1.3,
  HEIGHT = 4;

/** She twirls her baton, and all of them throw theirs at the same moment. */
function majorette(
  stage: Stage,
  col: number,
  row: number,
  [coat, skirt, cap]: Colors,
  step: number,
) {
  const flight = clamp((stage.time % THROWS) / FLIGHT);
  const up = 4 * flight * (1 - flight);
  row3(stage, col, row - 2, ' A ', [cap, cap, cap]);
  row3(stage, col, row - 1, ' @ ', [SKIN, SKIN, SKIN]);
  row3(stage, col, row, up ? '/#/' : '/#-', [SKIN, coat, SKIN]);
  row3(stage, col, row + 1, 'MWM', [skirt, coat, skirt]);
  row3(stage, col, row + 2, step ? "| '" : "' |", [WHITE, WHITE, WHITE]);
  const [glyph, dx, dy] = TURNS[stage.beat(11) & 3]!;
  const [x, y] = [col + 3, row - (up ? 1 : 0) - Math.round(up * HEIGHT)];
  stage.set(x, y, glyph, 0xe8eef8, On.lit);
  for (const end of [-1, 1]) stage.set(x + dx * end, y + dy * end, 'o', end > 0 ? GOLD : WHITE, On.lit); // prettier-ignore
}
