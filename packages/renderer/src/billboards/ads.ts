/**
 * What is on the billboards, and what they are made of, as pictures (drawings/upright.ts). Every ad is
 * made up: a thing and a word for it, never a brand. Each is as large as it is drawn and what is in its
 * corner goes on over the rest of its board, so its words stay whole.
 */
import type { Stamp } from '../drawings/furniture';
import { pictures } from '../drawings/upright';

/** What is printed in cream, whatever the tarp's own color, and in yellow. */
const WORDS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!&'].map((letter) => `${letter}s`).join('');
const YELLOW = WORDS.replaceAll('s', 'y');
type Ad = { ink: number; art: Stamp };
/** The tarp's color, what else is in which (`furniture.ts` INKS), and its rows in three sizes. */
const ad = (
  ink: number,
  others: string,
  large: readonly string[],
  small: readonly string[],
  least: string,
): Ad => ({ ink, art: ['p', others, large.join('\n'), small.join('\n'), least] });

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
  ], ':ICE:::'),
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
  ], ':COFFEE:'),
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
  ], ':SALE!:'),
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
  ], ':HOUSE:'),
  ad(0x98a0ac, `${YELLOW}(k)k@m#k`, [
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
  ], ':TIRES:'),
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
  ], ':BEACH:'),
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
  ], ':CHICKEN:'),
  ad(0x7c8690, WORDS, [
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
  ], '.YOUR.AD.'),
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
  // The bare frame behind it, which is seen through.
  frame: ['m', '', '+----\n|\\  /\n| \\/ \n| /\\ \n|/  \\\n+----', '+--\n|\\/\n|/\\\n+--', '+-'],
  truss: ['m', '', '\\  /\n \\/ \n /\\ \n/  \\', '\\/\n/\\', 'X'],
  // A tarp from behind, and lying where it came down.
  blank: ['q', ',p', '::::,::::\n::,::::::\n::::::,::', ':::,:\n:,:::', '::'],
  heap: ['p', '~q,q', ' ~%%~,  \n~%:%%%~,\n %%~%:%~\n  ~%%~  ', ' ~%~,\n~%:%~\n ~%% ', '%~'],
  ...shreds,
  flood: ['k', '^L*L', '^', '^', '*'],
} satisfies Record<string, Stamp>;
export type BoardPicture = AdPicture | keyof typeof made;
export const BOARD_PICTURES = pictures<BoardPicture>({ ...printed, ...made });
