/**
 * A billboard or an LED screen as it is from above: the top of its steel box, with a rim along either
 * side, over ground that is kept clear. From right above that is all there is of one, so it is drawn
 * at least so large that it is made out, on a flat map as well as in the middle of one that leans.
 */
import type { Spot, Uprights } from './upright';

export const TOP = {
  /** From the middle of its box to either side, m, and at least so many rows of characters. */
  deep: 0.6,
  rows: 1,
  /** Half its length, in rows of characters: as many at least, unless that is so many times its own. */
  long: 3,
  most: 2,
  /** Its steel, how bright that stays by night without a lamp of its own, and how bright a lit rim is. */
  ink: 0xe6edf8,
  within: 0xb4c2d8,
  unlit: 0.7,
  lit: 1,
  /** How far around it the ground is kept clear, characters. */
  clear: [1, 0.6],
} as const;

/** How wide and tall a character is over the ground, m. */
export type Character = readonly [wide: number, tall: number];
export type Box = { half: number; deep: number };

/** What is drawn of one so long, for characters that are so large: half of it, along and across, m. */
export const boxOf = (half: number, [, tall]: Character): Box => ({
  half: Math.min(Math.max(half, TOP.long * tall), TOP.most * half),
  deep: Math.min(Math.max(TOP.deep, TOP.rows * tall), half),
});

/** The same as whole steps of its size, too small to be seen, so that not every moment of a zoom is another one. */
export const steady = (character: Character) =>
  character.map((m) => 1.04 ** Math.round(Math.log(m) / Math.log(1.04))) as [number, number];

/** The pictures it takes, for a list of its own to have: its steel, and nothing. */
export const TOP_PICTURES = {
  truss: ['p', '', 'X', 'X', 'X'],
  bar: ['p', '', '#', '#', '#'],
  clear: ['p', '', '·', '·', '·'],
} as const;
type TopPicture = keyof typeof TOP_PICTURES;

/** A color as bright as it gets: an edge of single characters is little to see it by. */
function bright(ink: number) {
  const parts = [ink >> 16, (ink >> 8) & 255, ink & 255];
  const most = Math.max(...parts, 1);
  return parts.reduce((all, part) => all * 256 + Math.round((part * 255) / most), 0);
}

/** A rim: of steel, or of the color and the words of what hangs on that side, and how brightly that is lit. */
export type Rim<Name extends string = never> = { ink: number; lit: number; words?: Name };
export const STEEL_RIM: Rim = { ink: TOP.ink, lit: TOP.unlit };

export function topOf<Name extends string>(
  list: Uprights<Name | TopPicture>,
  spot: (right: number, front: number, high: number) => Spot,
  { half, deep }: Box,
  [low, high]: readonly [low: number, high: number],
  rims: readonly [front: Rim<Name>, back: Rim<Name>],
  [wide, tall]: Character,
) {
  const [aside, off] = [half + TOP.clear[0] * wide, deep + TOP.clear[1] * tall];
  list.sheet(spot(-aside, -off, low), spot(aside, -off, low), spot(-aside, off, low), { front: 'clear' }); // prettier-ignore
  list.sheet(spot(-half, -deep, high), spot(half, -deep, high), spot(-half, deep, high), { front: 'truss', ink: TOP.within, lit: TOP.unlit }); // prettier-ignore
  for (const right of [-half, half])
    list.line(spot(right, -deep, high), spot(right, deep, high), { ink: TOP.ink, lit: TOP.unlit }); // prettier-ignore
  rims.forEach(({ ink, lit, words }, side) => {
    // It runs to the right for whoever is before that side, by which the shader knows which way it faces.
    const way = side ? -1 : 1;
    const shows: Name | TopPicture = words ?? 'bar';
    list.line(spot(-half * way, deep * way, high + 0.1), spot(half * way, deep * way, high + 0.1), { ink: bright(ink), words: shows, lit }); // prettier-ignore
  });
}
