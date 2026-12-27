import type { SceneMarchers } from '@atlas/shared';
import type { Act } from '../act';
import { darken } from '../light';
import { closeOf, handsOf, shouldered, uniformed, type Uniform } from '../ranks';
import { alongside, isMark, roomOf } from '../people';
import { mix, On, type Ink, type Stage } from '../stage';
import { streamer } from '../vessels';
import { marched } from './walk';

/** They go at so many m a second, all of them with two steps a second. */
const STROLL = 1.3,
  TEMPO = 2;
type Ranks = {
  abreast: number;
  ranks: number;
  /** Shoulder to shoulder, not each with room round them. */
  close?: true;
  /** From one rank to the next, in ranks of those who go shoulder to shoulder. */
  apart: number;
};
/** How each kind of group marches. Whoever swings something needs more room. */
const RANKS: Readonly<Record<SceneMarchers, Ranks>> = {
  cadets: { abreast: 3, ranks: 7, close: true, apart: 1 },
  drums: { abreast: 3, ranks: 4, close: true, apart: 2 },
  lyres: { abreast: 3, ranks: 4, close: true, apart: 2 },
  majorettes: { abreast: 2, ranks: 4, apart: 3 },
};
/** How much darker the streets round them get, 0-1, so that their colors stand out. */
const DIMMED = 0.35;
/** Ranks left free ahead of a group for its flag, and behind it. */
const AHEAD = 4,
  AFTER = 1;

const CADETS: readonly Uniform[] = [
  [0xe8bc60, 0xc09848, 0xfff0b8],
  [0xf4f6fa, 0x6f8fe8, 0xffffff],
  [0x84c060, 0x6f9c4c, 0xc8f0a0],
  [0x7094ff, 0xd4dae4, 0xf4f6fa],
];
const PLAYERS: readonly Uniform[] = [
  [0xf0503c, 0xf4f0e4, 0xffd24a],
  [0x4f8ff0, 0xf4f6fa, 0xffd24a],
  [0x3fb87a, 0xf4f0e4, 0xffe9a8],
  [0xb070e8, 0xf4f0e4, 0xffd24a],
  [0xffa030, 0x5f7fe0, 0xffffff],
];
const GOLD: Ink = 0xffc83c,
  WHITE: Ink = 0xffffff;

/** One of them: where they are, their group and what they wear. */
type Marcher = {
  kind: SceneMarchers | 'flag';
  x: number;
  y: number;
  angle: number;
  n: number;
  wears: Uniform;
  /** The same for as long as they march. */
  who: string;
};

/** Groups of schools in ranks, one behind the other for as long as one looks on. */
export const parade: Act<'parade'> = (
  stage,
  { path, groups, speed = STROLL, start = 0 },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length) return;
  const middle = route.after(route.length / 2);
  darken(stage, middle.x, middle.y, route.length / 2, DIMMED);
  /** What one takes across the screen and down, who goes shoulder to shoulder, or has room. */
  const [near, loose] = [closeOf(stage), roomOf(stage)];
  /** Ranks lie along the screen's rows or its columns, or they would be ragged in a slanting street. */
  const sideways = Math.abs(Math.cos(middle.angle)) > 0.75;
  /** From one rank to the next, m, the same all along their way. */
  const behind = sideways
    ? near[0] / Math.abs(Math.cos(middle.angle))
    : near[1] / Math.abs(Math.sin(middle.angle));
  /** How many ranks further back each group begins than the one before it. */
  const deep = groups.map((kind) => RANKS[kind].ranks * RANKS[kind].apart + AHEAD + AFTER);
  const round = deep.reduce((all, one) => all + one, 0);
  const lead = start + time * speed;
  const all: Marcher[] = [];
  const add = (
    kind: Marcher['kind'],
    rank: number,
    out: number,
    n: number,
    wears: Uniform,
    own: number,
  ) => {
    // prettier-ignore
    const gone = lead - rank * behind;
    if (gone < 0 || gone > route.length) return;
    const { x, y, angle } = marched(stage, route, gone, behind);
    const [wide, tall] = kind !== 'flag' && RANKS[kind].close ? near : loose;
    const [px, py] = sideways ? [x, y + out * tall] : [x + out * wide, y];
    if (!stage.sees(px, py, wide + FLAG)) return;
    all.push({ kind, x: px, y: py, angle, n, wears, who: `${own}/${kind}/${n}` });
  };

  // Those who have left the path at its end need no look any more.
  const past = Math.max(0, Math.floor((lead - route.length) / behind / round) - 1);
  let rank = past * round;
  for (let k = past * groups.length; rank * behind <= lead; k++) {
    const kind = groups[k % groups.length]!;
    const { abreast, ranks, apart } = RANKS[kind];
    const own = seed * 1024 + k;
    const palette = kind === 'cadets' ? CADETS : PLAYERS;
    // Never the same as the group of its kind before it.
    const wears = palette[(k + Math.floor(stage.dice(own >> 2, 1) * 2)) % palette.length]!;
    add('flag', rank, 0, own, wears, own);
    for (let n = 0; n < abreast * ranks; n++) {
      const back = AHEAD + Math.floor(n / abreast) * apart;
      add(kind, rank + back, (n % abreast) - (abreast - 1) / 2, n, wears, own);
    }
    rank += deep[k % groups.length]!;
  }

  // Nothing of the street shows between them, or they'd be lost in it.
  const side = isMark(stage) ? 1 : 3;
  for (const { x, y } of all) {
    const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
    for (let down = -1; down <= 1; down++)
      for (let out = -side; out <= side; out++) stage.clear(col + out, row + down);
  }
  for (const one of all) march(stage, one);
};

/** How long a flag is, m. */
const FLAG = 1.8;
/** What goes on the next beat after a while: how often batons are thrown, s, and for how long. */
const THROWS = 4,
  FLIGHT = 1.3;
/** A baton as it turns, by eighths. */
const TURNS = '-\\|/';

/** One of them, and what they hold before them. */
function march(stage: Stage, { kind, x, y, angle, n, wears, who }: Marcher) {
  const step = stage.beat(TEMPO * 2) & 3;
  const close = kind !== 'flag' && RANKS[kind].close;
  if (close) shouldered(stage, wears, x, y, step, 0, who);
  else uniformed(stage, wears, x, y, angle, step, false, who);
  const [coat, , cap] = wears;
  // Between them and the back of whoever is before them.
  const [hx, hy] = close
    ? [
        x + Math.round(Math.cos(angle)) * 2 * stage.wide,
        y + Math.round(Math.sin(angle)) * stage.tall,
      ]
    : handsOf(stage, x, y, angle);
  switch (kind) {
    case 'flag':
      return streamer(
        stage,
        [hx, hy],
        angle + Math.PI * 0.8,
        FLAG,
        [coat, cap],
        n,
        On.lit,
        `holds${who}`,
      );
    case 'drums': {
      // Its white skin, which flashes as the sticks come down.
      const struck = (stage.beat(TEMPO) + n) & 1;
      return alongside(
        stage,
        `holds${who}`,
        hx,
        hy,
        struck ? '@' : 'O',
        struck ? WHITE : mix(WHITE, coat, 0.3),
        On.lit,
      );
    }
    case 'lyres': {
      // A run of notes goes through their ranks.
      const rings = (stage.beat(6) + n * 5) % 12 === 0;
      return alongside(
        stage,
        `holds${who}`,
        hx,
        hy,
        rings ? '*' : '#',
        rings ? WHITE : GOLD,
        On.lit,
      );
    }
    case 'majorettes': {
      // They twirl their batons, and all of them throw theirs at the same moment.
      const flies = stage.time % THROWS < FLIGHT;
      const glyph = TURNS[(stage.beat(flies ? 14 : 7) + (flies ? 0 : n)) & 3]!;
      alongside(stage, `holds${who}`, hx, hy, glyph, flies ? WHITE : mix(GOLD, WHITE, 0.4), On.lit);
    }
  }
}
