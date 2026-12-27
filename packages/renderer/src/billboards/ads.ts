/**
 * What is on the billboards, and what they are made of, as pictures (drawings/upright.ts). Every ad is
 * made up: a thing and a word for it, never a brand. None is gray, or its board would look like an
 * empty frame. Each is as large as it is drawn and what is in its corner goes on over the rest of its
 * board, so its words stay whole.
 */
import { TOP_PICTURES } from '../drawings/board-top';
import type { Stamp } from '../drawings/furniture';
import { pictures } from '../drawings/upright';

/** What is printed in cream, whatever the tarp's own color, and in yellow. */
const WORDS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!&'].map((letter) => `${letter}s`).join('');
const YELLOW = WORDS.replaceAll('s', 'y');
type Ad = { ink: number; word: string; art: Stamp };
/**
 * The tarp's color, what else is in which (`furniture.ts` INKS), its rows in two sizes, and the word on
 * its upper edge, which is all that is read of one so small that it has room for a row or two.
 */
const ad = (
  ink: number,
  others: string,
  large: readonly string[],
  small: readonly string[],
  word: string,
): Ad => ({ ink, word, art: ['p', others, large.join('\n'), small.join('\n'), large[0]![0]!.repeat(7)] }); // prettier-ignore

// prettier-ignore
export const ADS: readonly Ad[] = [
  ad(0xe070b8, `${WORDS}(s)s@s\\w/w#w`, [
    '::::::::::::::::::::',
    ':::(@@)::::ICE::::::',
    '::(@@@@)::::::::::::',
    ':::\\##/::::CREAM::::',
    '::::\\/::::::::::::::',
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    ':(@)::ICE::::',
    ':\\#/::CREAM::',
  ], 'ICE'),
  ad(0xb8743c, `${WORDS})s(s|s_s'sus`, [
    '::::::::::::::::::::',
    '::::(((:::::::::::::',
    ':::______::COFFEE:::',
    ':::|%%%%|)::::::::::',
    ":::'____'::::HOT!:::",
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    '::((:::::::::',
    ':|_|)COFFEE::',
  ], 'COFFEE'),
  ad(0xe04838, YELLOW, [
    '::::::::::::::::::::',
    '::%%::::::::::::%%::',
    '::::::BIG:SALE::::::',
    '::::::::::::::::::::',
    '::%%::50::OFF:::%%::',
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    '::BIG:SALE:::',
    ':::50:OFF::::',
  ], 'SALE!'),
  ad(0x48b060, `${WORDS}/r\\r_r[s]s|s`, [
    '::::::::::::::::::::',
    '::::/\\::::::::::::::',
    ':::/__\\::::HOUSE::::',
    '::/____\\::::::::::::',
    ':::[][]::::&:LOT::::',
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    ':/\\::HOUSE:::',
    ':[]::&:LOT:::',
  ], 'HOUSE'),
  ad(0xe0cc38, `${WORDS}(k)k@m#k`, [
    '::::::::::::::::::::',
    ':::(##):::::::::::::',
    '::(#@@#):::TIRES::::',
    '::(#@@#)::::::::::::',
    ':::(##)::::4:FOR:3::',
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    ':(@)::TIRES::',
    ':::::4:FOR:3:',
  ], 'TIRES'),
  ad(0x3c98e0, `${WORDS}~c@y^s`, [
    '::::::::::::::::::::',
    '::@@:::::::BEACH::::',
    ':@@@@:::::::::::::::',
    '::@@:::::::RESORT:::',
    '~^~~~^~~~~^~~~~^~~~~',
    '~~~~~~~~~~~~~~~~~~~~',
  ], [
    ':@:::::::::::',
    '::::BEACH::::',
    '~^~~~^~~~^~~~',
  ], 'BEACH'),
  ad(0xf0a030, `${WORDS}(r)r_r#r`, [
    '::::::::::::::::::::',
    ':::__:::::::::::::::',
    '::(##)=:::CHICKEN:::',
    ':(####)=::::::::::::',
    '::(__)::::BUCKET::::',
    '::::::::::::::::::::',
  ], [
    ':::::::::::::',
    ':(#)=CHICKEN:',
    '::::::BUCKET:',
  ], 'CHICKEN'),
  ad(0x34c4b4, WORDS, [
    '....................',
    '....................',
    '......YOUR..AD......',
    '....................',
    '........HERE........',
    '....................',
  ], [
    '.............',
    '...YOUR.AD...',
    '.....HERE....',
  ], 'YOUR AD'),
];
/** Which of them is up at the start on the `n`th board, and on its other side. */
export const adOf = (n: number) => ((n % ADS.length) + ADS.length) % ADS.length;

/** How many pictures of an ad there are with the wind in it. */
export const WAVES = 3;
/** The same with a wave going through it: every so many columns hang a row lower. */
export function waved(rows: string, phase: number): string {
  const all = rows.split('\n');
  if (all.length < 2) return rows;
  const lower = (x: number) => Math.sin(((x / 7 + phase / WAVES) * 2 + 0.1) * Math.PI) > 0.25;
  return all
    .map((row, y) =>
      [...row].map((letter, x) => (lower(x) ? all[Math.max(0, y - 1)]![x]! : letter)).join(''),
    )
    .join('\n');
}

const waves = (name: string, [ink, others, ...sizes]: Stamp) =>
  Array.from({ length: WAVES }, (_, phase) => [
    `${name}~${phase}`,
    [ink, others, ...sizes.map((rows) => waved(rows!, phase))] as unknown as Stamp,
  ]);
/** Its word as it is read on the upper edge of a tarp, whose color is on to either side. */
const rims = Object.fromEntries(
  ADS.map(({ word }, i) => {
    const row = `##${word.replace(' ', '\u00b7')}##`;
    return [`rim${i}`, ['p', WORDS, row, row, row]];
  }),
) as unknown as Record<`rim${number}`, Stamp>;
export type AdPicture = `ad${number}` | `ad${number}~${number}`;
const printed = Object.fromEntries(
  ADS.flatMap(({ art }, i) => [[`ad${i}`, art], ...waves(`ad${i}`, art)]),
) as Record<AdPicture, Stamp>;

/** What the wind has left of one along its edges, in two looks. */
// prettier-ignore
const shreds = {
  shreds: ['p', '',
    "%%:::::::::::::::%%%\n%:   ' :: '     ' :%\n:      '          ':\n'                  :\n:                   ",
    "%:::::::::%%%\n:  ' :  '   :\n'           '",
    ":  ' :%"],
  'shreds~': ['p', '',
    "%%%:::::::::::::::%%\n%: '   ::  '  '   :%\n:       '          :\n:                  '\n'                   ",
    "%%::::::::::%\n: '  : '    :\n'           '",
    ": '  :%"],
} satisfies Record<string, Stamp>;

const made = {
  // The bare frame behind it: nothing shows between its bars, or they would be lost in it.
  frame: ['p', '', '+----\n|\\··/\n|·\\/·\n|·/\\·\n|/··\\\n+----', '+--\n|\\/\n|/\\\n+--', '+-'],
  legs: ['m', '', '\\  /\n \\/ \n /\\ \n/  \\', '\\/\n/\\', 'X'],
  ...TOP_PICTURES,
  // A tarp from behind, and lying where it came down.
  blank: ['q', ',p', '::::,::::\n::,::::::\n::::::,::', ':::,:\n:,:::', '::'],
  heap: ['p', '~q,q', ' ~%%~,  \n~%:%%%~,\n %%~%:%~\n  ~%%~  ', ' ~%~,\n~%:%~\n ~%% ', '%~'],
  ...shreds,
  flood: ['k', '^L*L', '^', '^', '*'],
} satisfies Record<string, Stamp>;
export type BoardPicture = AdPicture | `rim${number}` | keyof typeof made;
export const BOARD_PICTURES = pictures<BoardPicture>({ ...printed, ...rims, ...made });
