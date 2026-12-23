import type { Act } from '../act';
import { cyclone } from '../cyclone';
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
const CALM = 0.15;
const GUSTY = 1.8;
/** What it tears loose at its hardest. */
const FLYING = 96;
/** How far beyond the screen that goes before it comes round again, characters. */
const MARGIN = 12;
/** Lightning far off in the clouds: how often, s, and how long the sky lights up. */
const LIGHTNING = { every: 11, lasts: 0.9 };

/** How long it takes to come up, and to die down before it ends, s. */
const SWELLS = 1.5;

export const storm: Act<'storm'> = (stage, act, time, seed) => {
  const { toward, eye, from = 0, to = Infinity } = act;
  if (eye) {
    cyclone(stage, eye, time);
    return;
  }
  const left = to - from - time;
  const strength = stage.still
    ? act.strength
    : act.strength * ease(-0.5, SWELLS, time) * ease(0, SWELLS, left);
  const turn = (toward * Math.PI) / 180;
  const wind: readonly [number, number] = [Math.sin(turn), -Math.cos(turn)];
  rain(stage, wind, strength, time);
  flying(stage, wind, strength, time, seed);
  const since = time % LIGHTNING.every;
  const flash = LIGHTNING.every - since;
  if (strength > 0.85 && !stage.still && flash < LIGHTNING.lasts)
    lightning(stage, Math.sin((flash / LIGHTNING.lasts) * Math.PI) ** 2);
};

/** Rain that the wind drives over the map in streaks, thicker and brighter where a gust passes. */
function rain(stage: Stage, wind: readonly [number, number], strength: number, time: number) {
  const { cols, rows, wide, tall } = stage;
  // The harder it blows, the less of it is falling and the more of it is flying.
  const blown = 0.5 + 1.5 * strength;
  const lean = leanOf(wind[0] * blown, 1 + wind[1] * blown * 0.4);
  // Streaks follow whole characters, so each is one unbroken line.
  const aside = lean === '|' ? 0 : Math.sign(wind[0]) || 1;
  const [homeX, homeY] = homeOf(stage);
  const gusts = evenly(cols, rows, (col, row) => {
    const [x, y] = [col - homeX, row - homeY];
    const along = (x * wind[0] + y * wind[1] * (tall / wide) - time * GUST.speed) / GUST.apart;
    const beside = (y * wind[0] - x * wind[1]) * 0.03;
    return noise(along, beside, 33) * 0.75 + noise(along * 2.7, beside * 2, 34) * 0.25;
  });
  for (const { long, rate, share, inks, tag } of RAINS) {
    const gone = Math.floor(time * rate);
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
/** What flies by, each as it turns over: iron off the roofs, branches, twigs and leaves. */
const LOOSE: readonly Flying[] = [
  {
    share: 0.2,
    looks: [
      ['=======', '#######'],
      ['\\#=\\   ', ' \\#=\\  ', '  \\#=\\ '],
      ['|#=|', '|#=|', '|#=|'],
      ['  /#=/', ' /#=/ ', '/#=/  '],
    ],
    inks: [0xc4d0dc, 0xe0844c, 0xa8bccc],
  },
  {
    share: 0.4,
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

/** Leaves, branches and pieces of roof that tumble by on the wind. */
function flying(
  stage: Stage,
  wind: readonly [number, number],
  strength: number,
  time: number,
  seed: number,
) {
  const { wide, tall, cols, rows } = stage;
  const [homeX, homeY] = homeOf(stage);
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
    const kind = LOOSE.find(({ share }) => stage.dice(own, 45) < share)!;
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

/** The first character of the ground, so that nothing slides along when the map pans. */
function homeOf(stage: Stage): readonly [number, number] {
  const [x, y] = stage.spot([0, 0]);
  return [Math.round(x / stage.wide), Math.round(y / stage.tall)];
}

/** The whole map lies in a pale light for a moment. */
function lightning({ light }: Stage, bright: number) {
  for (let i = 0; i < light.length; i += 4) {
    light[i] = light[i]! + 26 * bright;
    light[i + 1] = light[i + 1]! + 32 * bright;
    light[i + 2] = light[i + 2]! + 46 * bright;
    light[i + 3] = light[i + 3]! + 90 * bright;
  }
}
