/**
 * The characters of a stage as one number each, for what covers all of the screen: rain, clouds,
 * water. A character and its color are worked out once then, and only put down.
 */
import { LETTERS } from '../shaders/ascii';
import type { Ink, Stage } from './stage';

const sheets = new WeakMap<Uint8Array, Uint32Array>();
/** `Stage.marks`, four bytes at a time: 0 where the scene has nothing. */
export function wordsOf({ marks }: Stage) {
  let words = sheets.get(marks);
  if (!words) sheets.set(marks, (words = new Uint32Array(marks.buffer)));
  return words;
}
/** A character of a color as it is there. Whatever has a screen counts its bytes from the lowest. */
export const wordOf = (glyph: string, color: Ink) =>
  (((LETTERS.indexOf(glyph) + 1) << 24) | ((color & 255) << 16) | (color & 0xff00) | (color >> 16)) >>> 0; // prettier-ignore
