/**
 * A silent film, as the cinema of a scene shows it: made of light and shade only, frame by frame,
 * and written with the characters that have as much ink as a spot has light. Nothing of it is taken
 * from a film there was.
 */
import { noise } from './noise';
import { clamp, dimmed, mix, On, type Ink, type Stage } from './stage';

/** How large the drawings below take the picture to be, in characters. */
const [WIDE, HIGH] = [42, 16];

/** One frame: how much light there is at each character of the screen, 0-1. */
type Frame = { cols: number; rows: number; light: Float32Array };
type Shot = {
  seconds: number;
  /** The color it is dyed, as they were. */
  tint: Ink;
  /** What everyone does who sees it. */
  moves?: 'laughs' | 'ducks';
  draw: (frame: Frame, at: number, seconds: number) => void;
};

/** What the characters of a drawing are: dark, a little lit, half and bright; none of it if a dot. */
const SHADES: Readonly<Record<string, number>> = { '#': 0, d: 0.28, o: 0.55, w: 1 };

const HORSE = [
  [
    '...........##..........',
    '..........####....##...',
    '..........####...#####.',
    '###......######.###.###',
    '#.####################.',
    '..###################..',
    '..##################...',
    '.###...........######..',
    '##..............#..###.',
    '#.....................#',
  ],
  [
    '...........##..........',
    '..........####....##...',
    '.###......####...#####.',
    '##.##....######.###.###',
    '#..###################.',
    '..###################..',
    '..##################...',
    '..##.##.......##.##....',
    '.##...##.....##...##...',
    '.#.....#......#....#...',
  ],
  [
    '...........##..........',
    '..........####....##...',
    '..........####...#####.',
    '.####....######.###.###',
    '##..##################.',
    '#.###################..',
    '..##################...',
    '....####....#####......',
    '.....#####.###.........',
    '........#...##.........',
  ],
] as const;
const RUNNER = [
  [
    '....##....',
    '....###...',
    '....##....',
    '..#####...',
    '##.######.',
    '#..####..#',
    '...####...',
    '..##..##..',
    '###....##.',
    '#.......##',
  ],
  [
    '....##....',
    '....###...',
    '....##....',
    '...####...',
    '..######..',
    '..#####...',
    '...####...',
    '...####...',
    '....#.##..',
    '....##.#..',
  ],
] as const;
const HOUND = [
  ['............##..', '#..........#####', '.##############.', '..###########...', '.##.......####..', '##...........##.'],
  ['............##..', '.#.........#####', '###############.', '..###########...', '...###...###....', '....##..##......'],
] as const; // prettier-ignore
const ENGINE = [
  '.......#####.......',
  '.......#####.......',
  '.......#####.......',
  '....###########....',
  '..####ooooooo####..',
  '.###oo#######oo###.',
  '.##oo###www###oo##.',
  '.##oo##wwwww##oo##.',
  '.##oo###www###oo##.',
  '.###oo#######oo###.',
  '..####ooooooo####..',
  '.#################.',
  '.oo#############oo.',
  '...##o##o#o##o##...',
  '..##.#.#.#.#.#.##..',
] as const;
const SHIP = [
  '........#........',
  '......ww#ooo.....',
  '.....www#oooo....',
  '....wwww#ooooo...',
  '...wwwww#oooooo..',
  '..wwwwww#ooooooo.',
  '........#........',
  '########o########',
  '.###############.',
  '..#############..',
] as const;

/** Fills the frame: `at` says how light it is at a place, both 0-1 from the top left. */
function paint({ cols, rows, light }: Frame, at: (x: number, y: number) => number) {
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++)
      light[row * cols + col] = at((col + 0.5) / cols, (row + 0.5) / rows);
}
/** Lays a drawing over it, its middle at a place, `size` times as large as it is drawn. */
function put(
  { cols, rows, light }: Frame,
  drawing: readonly string[],
  x: number,
  y: number,
  size = 1,
  mirrored = false,
) {
  const [wide, high] = [drawing[0]!.length, drawing.length];
  const [across, down] = [(WIDE / cols / size), (HIGH / rows / size)]; // prettier-ignore
  const [left, top] = [x * cols - wide / across / 2, y * rows - high / down / 2];
  for (let row = Math.max(0, Math.floor(top)); row < Math.min(rows, top + high / down); row++)
    for (
      let col = Math.max(0, Math.floor(left));
      col < Math.min(cols, left + wide / across);
      col++
    ) {
      const at = Math.floor((col + 0.5 - left) * across);
      const shade = SHADES[drawing[Math.floor((row + 0.5 - top) * down)]?.[mirrored ? wide - 1 - at : at] ?? '.']; // prettier-ignore
      if (shade !== undefined) light[row * cols + col] = shade;
    }
}

/** They blink from one step of a drawing to the next so many times a second. */
const STEPS = 9;
const stepOf = <T>(drawings: readonly T[], at: number) =>
  drawings[Math.floor(at * STEPS) % drawings.length]!;

const SHOTS: readonly Shot[] = [
  {
    // A rider gallops past hills.
    seconds: 6.5,
    tint: 0xfff0cc,
    draw: (frame, at) => {
      paint(frame, (x, y) => {
        const hills = 0.4 + 0.1 * Math.sin(x * 5 + at * 0.8) + 0.05 * Math.sin(x * 13 + at * 2.1);
        if (y < hills) return 0.97;
        if (y < 0.8) return 0.63;
        // Tufts of grass fly by.
        const row = Math.floor(y * HIGH);
        return row > HIGH - 3 && noise(x * 16 + at * 14, row * 3.5, 92) > 0.68 ? 0.3 : 0.86;
      });
      const bound = Math.abs(Math.sin(at * STEPS * 1.05));
      put(frame, stepOf(HORSE, at), 0.42 + 0.14 * Math.sin(at * 0.9), 0.56 - 0.06 * bound);
    },
  },
  {
    // A man runs from a dog, and then the dog from him.
    seconds: 7,
    tint: 0xfff6e8,
    moves: 'laughs',
    draw: (frame, at, seconds) => {
      const half = seconds / 2;
      const back = at > half;
      const gone = (at % half) / half;
      paint(frame, (x, y) => {
        if (y > 0.88) return 0.42;
        // A street of houses: their roofs, and a window in each.
        const house = (x * 4) % 1;
        if (y < 0.12 + 0.1 * Math.abs(house - 0.5)) return 0.4;
        const window = Math.abs(house - 0.5) < 0.16 && y > 0.22 && y < 0.42;
        return window ? 0.5 : 0.97;
      });
      const x = back ? 1.35 - 1.75 * gone : -0.35 + 1.75 * gone;
      const [first, last] = [x + (back ? -0.2 : 0.2), x + (back ? 0.2 : -0.2)];
      put(frame, stepOf(RUNNER, at * 0.9), back ? last : first, 0.57, 1, back);
      put(frame, stepOf(HOUND, at * 1.1), back ? first : last, 0.7, 1, back);
    },
  },
  {
    // An engine comes straight at them.
    seconds: 5,
    tint: 0xf2f4ff,
    moves: 'ducks',
    draw: (frame, at, seconds) => {
      const near = (at / seconds) ** 2.6;
      const horizon = 0.4;
      paint(frame, (x, y) => {
        if (y < horizon) return 0.97;
        const deep = (y - horizon) / (1 - horizon);
        const off = Math.abs(x - 0.5);
        if (Math.abs(off - 0.03 - 0.3 * deep) < 0.012 + 0.012 * deep) return 0;
        if (off < 0.05 + 0.36 * deep && (1 / (deep + 0.12) + at * 2.2) % 1 < 0.32) return 0.3;
        return 0.75;
      });
      const size = 0.16 + 2.3 * near;
      for (let n = 0; n < 7; n++) {
        const up = n / 7 + ((at * 2) % (1 / 7));
        const spread = (0.06 + 0.16 * up) * (0.4 + size);
        paintOver(frame, 0.5 + 0.09 * Math.sin(n * 2.1 + at) * size, horizon - 0.02 - 0.42 * size * (0.5 + up), spread, 0.66); // prettier-ignore
      }
      put(frame, ENGINE, 0.5, horizon + 0.05 + 0.2 * near, size);
    },
  },
  {
    // A ship sails through the night.
    seconds: 6.5,
    tint: 0xa8ccff,
    draw: (frame, at) => {
      const [mx, my] = [0.74, 0.24];
      paint(frame, (x, y) => {
        const moon = Math.hypot((x - mx) * 2, y - my);
        if (moon < 0.16) return 1;
        if (y < 0.66)
          return clamp(0.5 - moon * 0.9) + (noise(x * 40, y * 40, 94) > 0.93 ? 0.7 : 0.08);
        const swell = Math.sin(x * 26 + at * 2 + Math.sin(y * 40) * 2);
        const path = clamp(1 - Math.abs(x - mx) * 5);
        return swell > 0.5 - path ? 0.25 + 0.7 * path : 0.1;
      });
      put(frame, SHIP, 0.12 + 0.09 * at, 0.52 + 0.025 * Math.sin(at * 2.2), 1.05);
    },
  },
  {
    // The last card, with a frame round it.
    seconds: 3.4,
    tint: 0xfff2d8,
    draw: (frame) =>
      paint(frame, (x, y) => {
        const edge = Math.min(x * 2.4, (1 - x) * 2.4, y, 1 - y);
        return edge > 0.1 && edge < 0.17 ? 0.7 : 0.05;
      }),
  },
];
const REEL = SHOTS.reduce((all, { seconds }) => all + seconds, 0);
const LAST = 'THE END';

/** A round spot of so much light, `reach` wide as a share of the frame. */
function paintOver(
  { cols, rows, light }: Frame,
  x: number,
  y: number,
  reach: number,
  shade: number,
) {
  const [left, right] = [Math.floor((x - reach) * cols), Math.ceil((x + reach) * cols)];
  const high = reach * 2;
  for (
    let row = Math.max(0, Math.floor((y - high) * rows));
    row < Math.min(rows, (y + high) * rows);
    row++
  )
    // prettier-ignore
    for (let col = Math.max(0, left); col < Math.min(cols, right); col++)
      if (Math.hypot((col + 0.5) / cols - x, ((row + 0.5) / rows - y) / 2) < reach)
        light[row * cols + col] = shade;
}

/** Characters by how much ink they have. */
const RAMP = ' .:-=+*o%#';
/** Seconds the picture takes to open round its middle, and to close again. */
const IRIS = 0.6;
/** Frames a second. */
const RATE = 16;

/** Which shot runs `time` s into the film, and how far it is. */
function shotAt(time: number) {
  let at = ((time % REEL) + REEL) % REEL;
  const n = SHOTS.findIndex(({ seconds }) => (at -= seconds) < 0);
  const shot = SHOTS[n]!;
  return { n, shot, at: at + shot.seconds };
}

/** What the film does to those who see it: how much light it throws on them, 0-1, and their mood. */
export type Seen = { light: number; moves?: Shot['moves']; at: number };

/** Shows the frame of a second on a screen of so many characters, and says what it does. */
export function film(
  stage: Stage,
  time: number,
  [left, top]: readonly [number, number],
  [cols, rows]: readonly [number, number],
): Seen {
  const now = Math.floor(time * RATE) / RATE;
  const { n, shot, at } = shotAt(now);
  const frame = { cols, rows, light: new Float32Array(cols * rows) };
  shot.draw(frame, at, shot.seconds);
  const beat = Math.floor(now * RATE) & 0xffff;
  // The lamp flickers, the picture is scratched, and dust runs through it.
  const lamp = stage.still ? 1 : 0.86 + 0.14 * stage.dice(beat, 81);
  const scratch =
    stage.dice(beat >> 2, 82) < 0.5 ? Math.floor(stage.dice(beat >> 2, 83) * cols) : -1;
  const open = 1.25 * clamp(Math.min(at, shot.seconds - at) / IRIS);
  let all = 0;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const [x, y] = [((col + 0.5) / cols) * 2 - 1, ((row + 0.5) / rows) * 2 - 1];
      const out = Math.hypot(x, y * 0.8);
      let light = frame.light[row * cols + col]! * (1 - 0.12 * out ** 4);
      if (out > open) light = 0;
      else if (col === scratch) light = Math.max(light, 0.7);
      else if (stage.dice(row * 64 + col, beat + 1000) > 0.996) light = 1 - light;
      all += light;
      const glyph = RAMP[Math.min(RAMP.length - 1, Math.floor(light * RAMP.length))]!;
      const ink = dimmed(mix(0x30323c, shot.tint, clamp(light * 1.15)), 1 - lamp);
      stage.set(left + col, top + row, glyph === ' ' ? '.' : glyph, glyph === ' ' ? 0x1c1e26 : ink, On.lit); // prettier-ignore
    }
  if (n === SHOTS.length - 1 && open > 1) {
    const from = left + ((cols - LAST.length * 2 + 1) >> 1);
    [...LAST].forEach((letter, i) => {
      if (letter !== ' ') stage.set(from + i * 2, top + (rows >> 1), letter, dimmed(0xffffff, 1 - lamp), On.lit); // prettier-ignore
    });
  }
  return {
    light: clamp((all / (cols * rows)) * 1.5) * lamp,
    moves: shot.moves,
    at: at / shot.seconds,
  };
}
