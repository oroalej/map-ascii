/**
 * What stands in the streets, each a few characters: drawn large, small, or as one mark, by how much
 * ground a character covers.
 */
import { FITS } from '../characters';
import { letter } from '../shaders/drawings';

/** 0xRRGGBB by the letter for it; the capitals shine by themselves. */
const INKS: Record<string, number> = {
  w: 0xc99a62, // wood
  s: 0xe8d9b4, // stone
  m: 0xa9b1c2, // metal
  k: 0x5f6675, // metal, in the shade
  c: 0x69c8ee, // water
  b: 0x5b8cff,
  r: 0xff5a4a,
  y: 0xffd24a,
  g: 0x6cc95c, // leaves
  L: 0xffd88a, // a lamp
  R: 0xff4030,
  A: 0xffb520,
  G: 0x40f080,
  B: 0x6fa0ff,
  // Whatever color a thing that leans was given, and the same in the shade (upright.ts `PAINT`).
  p: 0xff00ff,
  q: 0xfe00ff,
};

/**
 * Its ink, then what wears another (`~c`: its `~` are water); and it large, small and least. Only
 * what shines is worth a mark farther out than that. A space leaves what is under it, a middle dot
 * clears it.
 */
export type Stamp = readonly [
  ink: string,
  others: string,
  large: string,
  small: string,
  least: string,
  far?: string,
];
const signal = (lens: string, at: number): Stamp => [
  'k',
  `@${lens}`,
  `.-.\n${[0, 1, 2].map((i) => `|${i === at ? '@' : '.'}|\n`).join('')}'|'\n |`,
  '[@]\n |',
  '@',
  '@',
];
/** The seconds left, a character each, at any size. */
const digits = (lens: string) => [...'0123456789'].map((n): Stamp => [lens, '', n, n, n]);
const COUNTS = { red: digits('R'), amber: digits('A'), green: digits('G') };
const walker = (light: string): Stamp => ['k', `i${light}.${light}`, '[i]\n |', 'i', '.'];

/**
 * How many rows each column of a flag hangs below its pole's top, in each look `flagLook` picks
 * (shaders/drawings/flags.ts): straight out where the map holds still, limp where no wind lifts it,
 * half out in what blows between the gusts, and four steps of a wave from its pole to its end.
 */
const FLOWN = ['0000', 'limp', '0123', '0011', '0001', '0100', '0110'] as const;
/**
 * A flag's looks, on a pole in the middle of the stamp: blown to the right, and then to the left.
 * `cloth` is its columns from the pole, `limp` the one they make without wind.
 */
export function flag(cloth: readonly string[], limp: string, height: number): string[] {
  const looks = FLOWN.map((drops) => {
    const columns =
      drops === 'limp'
        ? [limp.padEnd(height)]
        : cloth.map((column, x) => (' '.repeat(Number(drops[x])) + column).padEnd(height));
    return Array.from({ length: height }, (_, y) =>
      `${' '.repeat(cloth.length)}|${columns.map((column) => column[y]).join('')}`.padEnd(
        2 * cloth.length + 1,
      ),
    );
  });
  // Still and limp are the same whichever way it blows.
  const left = looks
    .slice(2)
    .map((rows) => rows.map((row) => [...row].reverse().join('').replaceAll('>', '<')));
  return [...looks, ...left].map((rows) => rows.join('\n'));
}
/** The looks of one thing, the same inks for all of them. */
export const looksFrom = (
  ink: string,
  others: string,
  ...sizes: readonly [string[], string[], string[]]
): Stamp[] => sizes[0].map((large, i) => [ink, others, large, sizes[1][i]!, sizes[2][i]!]);

const FLAGS = looksFrom(
  'm',
  '#b=r>y<yPbFb',
  flag(['>>', '#=', '#=', '#='], '>#=', 4),
  flag(['#=', '#='], '#=', 3),
  [...'PPPPFPFPFPFP'],
);
const PAROLS: Stamp[] = [
  ['R', '*L', ' ^\n<*>\n/ \\', '<*>', '+', '+'],
  ['L', '*R', '\\|/\n-*-\n/ \\', '-*-', 'x', 'x'],
  ['G', '*L', ' v\n>*<\n/ \\', '>*<', '+', '+'],
];
/** One kind of bulb after another takes the next of these, until each has had them all. */
const BULBS = 'RLBA';
const FIRS = Array.from({ length: 3 * BULBS.length }, (_, step): Stamp => {
  const [o, x, star] = [0, 3, 1].map(
    (at, kind) => BULBS[(at + Math.floor((step + 2 - kind) / 3)) % BULBS.length],
  );
  // From above: branches all round, bulbs on them, and its star in the middle.
  return [
    'g',
    `*${star}o${o}x${x}`,
    "    .%&%.\n  &o%&x&%o&\n %&x%&o&%x&%\n&%o&%&*&%&o%&\n %&x%&o&%x&%\n  &o%&x&%o&\n    '%&%'",
    '  %o&x%\n &x%o%x&\n%o&%*%&o%\n &x%o%x&\n  %x&o%',
    // Its star, from too far to tell the bulbs apart.
    step % 3 === 2 ? '*' : '&',
  ];
});

/** The most ground a character covers, m, for each size; the last goes as far as streets do. */
const SIZES = [0.36, 0.78, FITS.standing, Infinity];
/** Which size they are drawn in where one covers so many `meters`: 0 is large, and 3 a mark. */
export const stampSize = (meters: number) => SIZES.findIndex((most) => meters < most);

/** Each stands on the middle of its last row. The first ones are in the order of `markVertex`. */
export const STAMPS = {
  statue: ['s', "-m|m.m'm", ".---.\n|(@)|\n'---'", '[@]', '@'],
  bench: ['w', '', '._____.\n[_____]', '[==]', '='],
  fountain: ['s', "~c'c,coc", "  ,'.'\n (~'~~)\n(~~~~~~)\n '----'", " ,'.\n(~~)", 'o'],
  gate: ['s', '', '.--.\n|  |', 'n', 'n'],
  stop: ['m', '[b]bUyByTySy', '[BUS]\n  |\n  |', '[B]\n |', 'T'],
  shelter: ['m', '_w|k', '/^^^^^^\\\n|      |\n|______|', '/^^\\\n|__|', 'n'],
  lamp: ['m', '@L*L', '(@)', '(*)', '*', '*'],
  lantern: ['m', '@L*L', '.^.\n(@)\n |\n |', '(*)\n |', '*', '*'],
  pole: ['k', '', '-+-\n |', '+', "'"],
  flag: FLAGS[0]!,
  red: signal('R', 0),
  amber: signal('A', 1),
  green: signal('G', 2),
  // One without power, or between two blinks. From afar it is what the others are, but gray and out:
  // a junction in the dark still has its lights.
  dark: ['k', '@m', ".-.\n|.|\n|.|\n|.|\n'|'\n |", '[.]\n |', '@', '@'],
  walk: walker('G'),
  wait: walker('R'),
  parol: PAROLS[0]!,
  fir: FIRS[0]!,
  stops: COUNTS.red[0]!,
  slows: COUNTS.amber[0]!,
  goes: COUNTS.green[0]!,
  // On a grave, which the ground's own pass is under.
  candle: ['L', '', "'", "'", "'", "'"],
  // A lone lamp on a post or a wall.
  bulb: ['m', '@L*L', '-@', '*', '*'],
  // A lantern of a promenade: a glass with a roof, from above.
  globe: ['m', '@L*L', ".-.\n(@)\n'-'", '(@)', '(*)', '*'],
} satisfies Record<string, Stamp>;
export type StampKind = keyof typeof STAMPS;
const KINDS = Object.keys(STAMPS);
export const stampIndex = (kind: StampKind) => KINDS.indexOf(kind);

/** What a stamp has more than one look for, all as large as its first: that is what `STAMPS` has. */
export type Looks = Readonly<Record<string, readonly Stamp[]>>;
export const LOOKS = {
  flag: FLAGS,
  parol: PAROLS,
  fir: FIRS,
  stops: COUNTS.red,
  slows: COUNTS.amber,
  goes: COUNTS.green,
} satisfies Looks;

/** How wide the sheet is: as the widest stamp. */
export const SHEET = 13;
/**
 * The stamps under each other: each character's color, and in alpha which it is, 0 for none and past
 * 128 where it shines by itself; and where each one is, by size: columns, rows, and its first row.
 * A stamp's other looks follow it, each as many rows on.
 */
export function stampSheet(
  stamps: Readonly<Record<string, Stamp>> = STAMPS,
  looks: Looks = LOOKS,
  wide = SHEET,
) {
  const texels: number[] = [];
  const places: [number[], number[], number[], number[]] = [[], [], [], []];
  const draw = ([ink, others]: Stamp, rows: readonly string[]) => {
    for (const character of rows.map((row) => row.padEnd(wide)).join('')) {
      const at = others.indexOf(character);
      const by = at < 0 ? ink : others[at + 1]!;
      const color = INKS[by]!;
      if (character === ' ') texels.push(0, 0, 0, 0);
      else if (character === '\u00b7') texels.push(0, 0, 0, 128);
      else
        texels.push(
          color >> 16,
          (color >> 8) & 255,
          color & 255,
          letter(character) + (by < 'a' ? 128 : 0),
        );
    }
  };
  for (const [name, stamp] of Object.entries(stamps))
    for (const size of [0, 1, 2, 3] as const) {
      const rows = stamp[size + 2]?.split('\n');
      if (!rows) {
        places[size].push(0, 0, 0);
        continue;
      }
      const columns = Math.max(...rows.map((row) => row.length));
      places[size].push(columns, rows.length, texels.length / 4 / wide);
      for (const look of looks[name] ?? [stamp]) draw(look, look[size + 2]!.split('\n'));
    }
  return { texels: Uint8Array.from(texels), places };
}
