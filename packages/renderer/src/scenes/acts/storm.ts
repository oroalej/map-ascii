import type { Act } from '../act';
import { cyclone } from '../cyclone';
import { frontsOf, homeOf, windToward } from '../gusts';
import { lightning } from '../lightning';
import { evenly, noise } from '../noise';
import { clamp, dimmed, ease, leanOf, mix, type Ink, type Stage } from '../stage';

/** The rain nearest to whoever looks, and the rain behind it. */
const TONES = 8;
const RAINS = [
  { long: 3, rate: 24, share: 0.12, from: 0x3e5670, to: 0x86a6c6, tag: 31 },
  { long: 5, rate: 40, share: 0.1, from: 0x7898b8, to: 0xe0f0ff, tag: 35 },
].map(({ from, to, ...rain }) => ({
  ...rain,
  inks: Array.from({ length: TONES }, (_, i) => mix(from, to, i / (TONES - 1))),
}));
/** How far apart gusts are, and how fast they go over the map, characters (a second). */
const GUST = { apart: 58, speed: 46 };
/** How thick the rain is between gusts, and how much thicker where one passes. */
const CALM = 0.12;
const GUSTY = 2.1;
/** How hard it blows before fronts of gusts come one by one. */
const FRONTS = 0.5;
/** How hard it has to blow, and how much of it up the screen, to drive the rain that way. */
const UPHILL = { from: 0.6, wind: -0.35 };
/** How strong a storm has to be for lightning. */
const THUNDERS = 0.85;
/** What it tears loose at its hardest. */
const FLYING = 92;
/** How far beyond the screen that goes before it comes round again, characters. */
const MARGIN = 12;

/** How long it takes to come up, and to die down before it ends, s. */
const SWELLS = 1.5;

export const storm: Act<'storm'> = (stage, act, time, seed) => {
  const { toward, eye, from = 0, to = Infinity } = act;
  if (eye) {
    cyclone(stage, eye, time);
    lightning(stage, time, seed, false);
    return;
  }
  const left = to - from - time;
  const strength = stage.still
    ? act.strength
    : act.strength * ease(-0.5, SWELLS, time) * ease(0, SWELLS, left);
  const wind = windToward(toward);
  rain(stage, wind, strength, act.strength, time);
  if (act.strength > THUNDERS) lightning(stage, time, seed);
  flying(stage, wind, strength, act.strength, time, seed);
};

/** Rain that the wind drives over the map in streaks, thicker and brighter where a gust passes. */
function rain(
  stage: Stage,
  wind: readonly [number, number],
  strength: number,
  /** How strong the storm gets: its streaks lean the same way while it comes up. */
  most: number,
  time: number,
) {
  const { cols, rows, wide, tall } = stage;
  // The harder it blows, the less of it is falling and the more of it is flying.
  const blown = 0.5 + 1.5 * most;
  // One that blows up the screen takes it along.
  const up = most > UPHILL.from && wind[1] < UPHILL.wind;
  const lean = up ? leanOf(wind[0], wind[1]) : leanOf(wind[0] * blown, 1 + wind[1] * blown * 0.4);
  // Streaks follow whole characters, so each is one unbroken line.
  const aside = lean === '|' ? 0 : lean === '/' ? -1 : lean === '\\' ? 1 : Math.sign(wind[0]) || 1;
  const [homeX, homeY] = homeOf(stage);
  const front = frontsOf(stage, wind);
  const fronts = clamp((strength - FRONTS) / (1 - FRONTS));
  const gusts = evenly(cols, rows, (col, row) => {
    const [x, y] = [col - homeX, row - homeY];
    const along = (x * wind[0] + y * wind[1] * (tall / wide) - time * GUST.speed) / GUST.apart;
    const beside = (y * wind[0] - x * wind[1]) * 0.03;
    const loose = noise(along, beside, 33) * 0.75 + noise(along * 2.7, beside * 2, 34) * 0.25;
    return loose + (loose * 0.8 + front(col, row) * 0.6 + 0.04 - loose) * fronts;
  });
  for (const { long, rate, share, inks, tag } of RAINS) {
    const gone = Math.floor(time * rate) * (up ? -1 : 1);
    // Lanes side by side, down the screen or, when it flies level, across it.
    const level = lean === '-';
    const lanes = level ? rows : cols + (aside ? rows : 0);
    const first = !level && aside > 0 ? -rows : 0;
    for (let lane = 0; lane < lanes; lane++) {
      const own = level ? lane - homeY : lane + first - homeX + aside * homeY;
      const late = Math.floor(stage.dice(own, tag) * long);
      const start = (level ? -aside * homeX : -homeY) - gone + late;
      // Whole streaks, from the first that shows.
      const steps = level ? cols : rows;
      for (let at = -wrap(start, long); at < steps; at += long) {
        const roll = stage.dice(own * 389 + Math.round((start + at) / long), tag + 1);
        if (roll >= share * strength * (CALM + GUSTY)) continue;
        for (let i = Math.max(0, at); i < Math.min(steps, at + long); i++) {
          const col = level ? (aside > 0 ? i : cols - 1 - i) : lane + first + aside * i;
          const row = level ? lane : i;
          if (col < 0 || col >= cols) continue;
          const gust = gusts(col, row);
          if (roll < share * strength * (CALM + GUSTY * clamp((gust - 0.34) * 2.6)))
            stage.set(col, row, lean, inks[Math.floor(clamp(gust * 1.3) * (TONES - 0.01))]!);
        }
      }
    }
  }
}

type Flying = { share: number; looks: readonly (readonly string[])[]; inks: readonly Ink[] };
/** What flies by, each as it turns over: iron off the roofs, palm leaves, branches, twigs, leaves. */
const LOOSE: readonly Flying[] = [
  {
    share: 0.17,
    looks: [
      ['=======', '#######'],
      ['\\#=\\   ', ' \\#=\\  ', '  \\#=\\ '],
      ['|#=|', '|#=|', '|#=|'],
      ['  /#=/', ' /#=/ ', '/#=/  '],
    ],
    inks: [0xc4d0dc, 0xe0844c, 0xa8bccc],
  },
  {
    share: 0.3,
    looks: [
      [' \\\\\\ ', '-=====%', ' //// '],
      ['\\- ', ' \\#-', '-\\#\\', ' -|\\%'],
      [' % ', '\\#/', '\\#/', ' | '],
      ['  -/', '-#/ ', '/#/-', '%|- '],
    ],
    inks: [0x9fd858, 0x7cc050, 0xb8cc58],
  },
  {
    share: 0.45,
    looks: [
      ['  %&%*', '--=%&&', '   *% '],
      ['\\  *  ', ' \\%&* ', '  %&%*'],
      ['  | ', ' %|%', '&%&*'],
      ['   /', '%&/ ', '*&% '],
    ],
    inks: [0x8fc04a, 0xa8a84a, 0x7fae58],
  },
  { share: 0.6, looks: [['--<'], ['\\*'], ['Y'], ['*/']], inks: [0xb08a54, 0xa07c48] },
  { share: 1, looks: [['*'], ['%'], ["'"], ['&']], inks: [0x9fe05a, 0xc8d048, 0x78c04a, 0xe0a848] },
];

/** Under this strength a storm takes no roofs and no palm leaves along, only twigs and leaves. */
const HEAVY = 0.5;

/** Leaves, branches and pieces of roof that tumble by on the wind. */
function flying(
  stage: Stage,
  wind: readonly [number, number],
  strength: number,
  /** How strong the storm gets, which decides what it can tear loose. */
  most: number,
  time: number,
  seed: number,
) {
  const { wide, tall, cols, rows } = stage;
  const [homeX, homeY] = homeOf(stage);
  const least = most < HEAVY ? LOOSE[1]!.share : 0;
  // They come round again beyond the edges of the screen.
  const [across, down] = [cols + MARGIN * 2, rows + MARGIN * 2];
  for (let n = 0; n < FLYING * strength; n++) {
    const own = seed * 128 + n;
    const gone = time * (30 + 34 * stage.dice(own, 41));
    const bob = Math.sin(time * (2 + 2 * stage.dice(own, 42)) + own) * 2.4;
    const x = homeX + stage.dice(own, 43) * across + wind[0] * gone - wind[1] * bob;
    const y = homeY + stage.dice(own, 44) * down + (wind[1] * gone * wide) / tall + wind[0] * bob;
    const [col, row] = [
      Math.floor(wrap(x, across)) - MARGIN,
      Math.floor(wrap(y + gone * 0.05, down)) - MARGIN,
    ];
    const kind = LOOSE.find(({ share }) => least + stage.dice(own, 45) * (1 - least) < share)!;
    const look = kind.looks[Math.floor(time * (4 + 5 * stage.dice(own, 46)) + own) % 4]!;
    const ink = kind.inks[Math.floor(stage.dice(own, 47) * kind.inks.length)]!;
    look.forEach((line, i) =>
      [...line].forEach((glyph, j) => {
        if (glyph !== ' ') stage.set(col + j, row + i, glyph, glyph === '=' ? dimmed(ink, 0.35) : ink); // prettier-ignore
      }),
    );
  }
}
const wrap = (at: number, size: number) => ((at % size) + size) % size;
