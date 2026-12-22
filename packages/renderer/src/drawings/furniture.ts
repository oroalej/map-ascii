/**
 * What stands in the streets, each a few characters: drawn large, small, or as one mark, by how much
 * ground a character covers.
 */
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
const walker = (light: string): Stamp => ['k', `i${light}.${light}`, '[i]\n |', 'i', '.'];

/** Each stands on the middle of its last row. The first ones are in the order of `markVertex`. */
export const STAMPS = {
  statue: ['s', '=m[m]m', '  o\n /|\\\n / \\\n[===]', ' o\n/|\\\n[=]', 'i'],
  bench: ['w', '', '._____.\n[_____]', '[==]', '='],
  fountain: ['s', "~c'c,coc", "  ,'.'\n (~'~~)\n(~~~~~~)\n '----'", " ,'.\n(~~)", 'o'],
  gate: ['s', '', '.--.\n|  |', 'n', 'n'],
  stop: ['m', '[b]bUyByTySy', '[BUS]\n  |\n  |', '[B]\n |', 'T'],
  shelter: ['m', '_w|k', '/^^^^^^\\\n|      |\n|______|', '/^^\\\n|__|', 'n'],
  lamp: ['m', '@L*L', '(@)', '(*)', '*', '*'],
  lantern: ['m', '@L*L', '.^.\n(@)\n |\n |', '(*)\n |', '*', '*'],
  pole: ['k', '', '-+-\n |', '+', "'"],
  flag: ['m', '#b=r>yPb', '|>###\n|>===\n|\n|', '|##\n|==\n|', 'P'],
  red: signal('R', 0),
  amber: signal('A', 1),
  green: signal('G', 2),
  walk: walker('G'),
  wait: walker('R'),
  parol: ['R', '*L', ' ^\n<*>\n/ \\', '<*>', '+', '+'],
  fir: [
    'G',
    '*LoRxA|w_w',
    '      *\n     /o\\\n    /x*x\\\n   /o*x*o\\\n  /*x*o*x*\\\n /o*x*x*x*o\\\n/x*o*x*x*o*x\\\n     |_|',
    '    *\n   /o\\\n  /x*x\\\n /o*x*o\\\n/*x*o*x*\\\n   |_|',
    '^',
  ],
} satisfies Record<string, Stamp>;
export type StampKind = keyof typeof STAMPS;
const KINDS = Object.keys(STAMPS);
export const stampIndex = (kind: StampKind) => KINDS.indexOf(kind);

/** How wide the sheet is: as the widest stamp. */
export const SHEET = 13;
/**
 * The stamps under each other: each character's color, and in alpha which it is, 0 for none and past
 * 128 where it shines by itself; and where each one is, by size: columns, rows, and its first row.
 */
export function stampSheet(stamps: Readonly<Record<string, Stamp>> = STAMPS) {
  const texels: number[] = [];
  const places: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const [ink, others, large, small, least, far] of Object.values(stamps))
    [large, small, least, far].forEach((art, size) => {
      if (!art) return void places[size]!.push(0, 0, 0);
      const rows = art.split('\n');
      const columns = Math.max(...rows.map((row) => row.length));
      places[size]!.push(columns, rows.length, texels.length / 4 / SHEET);
      for (const character of rows.map((row) => row.padEnd(SHEET)).join('')) {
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
    });
  return { texels: Uint8Array.from(texels), places };
}
