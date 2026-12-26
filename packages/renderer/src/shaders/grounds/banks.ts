/**
 * The banks of earth round ponds that were dug (grounds/ponds.ts): dark and wet by the water, trodden
 * pale along the top, where people walk, and with grass on their other side.
 */
import { DIKE } from '@atlas/shared';
import { strawGlsl } from '../../life/year';
import { letters } from '../drawings';
import { float } from '../float';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as banksVertex } from './sheet';

export const BANK_LOOK = {
  /** Up to how much ground a character covers, m, a bank shows its sides; and there is one. */
  sides: 0.8,
  far: 4,
  /** How far up from the water it is wet, and how wide the way along it, m. */
  wet: 0.55,
  way: 1,
} as const;

export const banksFragment = letters(/* glsl */ `${sheetGlsl}${strawGlsl}
void main() {
${startGlsl}  float off = -edge.r;
${litGlsl}  bool sides = wide < ${float(BANK_LOOK.sides)};
  if (off < 0.0 || off > max(${float(DIKE)} * (sides ? 0.8 + 0.5 * diceOf(hash, 16) : 1.0), 0.7 * u_box.y / u_perMeter)) discard;
  int glyph;
  vec3 ink;
  if (sides && off < ${float(BANK_LOOK.wet)}) {
    glyph = dice < 0.4 ? '%' : dice < 0.75 ? ':' : ',';
    ink = quiet(vec3(0.42, 0.3, 0.2), 6.0) * tone;
  } else if (sides && off > ${float(BANK_LOOK.wet + BANK_LOOK.way)}) {
    glyph = dice < 0.4 ? '"' : dice < 0.7 ? ';' : 'v';
    ink = strawed(quiet(vec3(0.3, 0.58, 0.18), 6.5) * tone, u_straw);
  } else {
    glyph = dice < 0.55 ? '=' : dice < 0.85 ? '-' : ':';
    ink = quiet(vec3(0.86, 0.66, 0.42), 6.0) * tone;
  }
  put(glyph, ink, seen);
}
`);
