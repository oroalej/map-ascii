/** Small people seen from the front, who stand on a floor that is drawn and not on the map. */
import { mix, On, type Ink, type Stage } from './stage';

const SHIRTS: readonly Ink[] = [
  0xf4f0e4, 0xe8604a, 0x5f9ae0, 0xf2d24a, 0x6fc07a, 0xf08fb0, 0xc9a07a, 0x9a8fe0,
];
const LEGS: readonly Ink[] = [0x86a8dc, 0x9a8a78, 0x7a86a8, 0xb89a70];
const SKIN: Ink = 0xe69e70,
  LOAD: Ink = 0xd8b070;

/** What one of them does, and which step of it: walks have four. */
export type Folk = {
  does: 'walks' | 'stands' | 'sits' | 'sleeps';
  step?: number;
  child?: boolean;
  /** A bundle on their head, a bag in the hand, or an umbrella over them. */
  has?: 'bundle' | 'bag' | 'umbrella';
  /** Which way they go: 1 to the right. */
  way?: number;
  shirt?: Ink;
  /** 0–1: how much light there is on them. */
  light?: number;
};

/** The two legs of someone through a stride. */
const STRIDE = ['/ \\', ' | ', '/ \\', ' ) '];

/** The `own`th of them, three characters broad, with their feet in a row and their middle in a column. */
export function folk(stage: Stage, own: number, col: number, foot: number, how: Folk) {
  const { does, step = 0, child, has, way = 1, light = 1 } = how;
  const pick = (list: readonly Ink[], tag: number) => list[Math.floor(stage.dice(own, tag) * list.length)]!; // prettier-ignore
  const shirt = how.shirt ?? pick(SHIRTS, 131);
  const put = (at: number, row: number, glyphs: string, ink: Ink) => {
    for (let i = 0; i < glyphs.length; i++)
      if (glyphs[i] !== ' ') stage.set(at + i, row, glyphs[i]!, mix(0x10131c, ink, light), On.lit);
      else stage.clear(at + i, row);
  };
  if (does === 'sleeps') {
    // On a mat, under a sheet.
    put(col - 1, foot, '####', shirt);
    return put(col - 2, foot, '@', SKIN);
  }
  const head = child ? 'o' : '@';
  if (does === 'sits') {
    put(col - 1, foot - 1, ` ${head} `, SKIN);
    put(col - 1, foot, '(#)', shirt);
    return put(way > 0 ? col + 1 : col - 1, foot, way > 0 ? '>' : '<', pick(LEGS, 132));
  }
  const waist = child ? foot : foot - 1;
  if (!child)
    put(col - 1, foot, does === 'walks' ? STRIDE[step & 3]! : '| |', pick(LEGS, 132)); // prettier-ignore
  put(col - 1, waist, child ? (step & 1 ? '(#)' : '/#\\') : has === 'bundle' ? ' # ' : '/#\\', shirt); // prettier-ignore
  put(col - 1, waist - 1, has === 'bundle' ? `\\${head}/` : ` ${head} `, SKIN);
  if (has === 'bundle') put(col - 1, waist - 2, '{%}', LOAD);
  if (has === 'umbrella') {
    put(col - 2, waist - 2, '/=^=\\', pick(SHIRTS, 139));
    stage.set(col + way, waist - 1, '|', LOAD, On.lit);
  }
  if (has === 'bag') put(col + 2 * way, foot, '&', LOAD);
}
