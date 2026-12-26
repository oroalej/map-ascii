/**
 * The gravel of a power station's yard from straight above (grounds/power/): gray, even and quiet, with
 * nothing growing on it, so that the steel over it stands out; and the curb that keeps it in.
 */
import { letters } from '../drawings';
import { Ground } from '../drawings/streets';
import { float } from '../float';
import { litGlsl, sheetGlsl } from './sheet';
export { sheetVertex as gravelVertex } from './sheet';

export const GRAVEL_LOOK = {
  /** Up to how much ground a character covers, m, there is any. */
  far: 9,
  /** How wide its curb is, m, and up to how much ground a character covers that shows, m. */
  curb: 0.7,
  near: 1.4,
} as const;

export const gravelFragment = letters(/* glsl */ `${sheetGlsl}
void main() {
  vec2 mid = middle(), on = groundAt(mid);
  int made = madeAt(mid);
  float d = inside(mid);
  // The paving that the tiles have there is this; a road through it and a roof stay as they are.
  if (d > 0.0 || made == ${Ground.none} || made == ${Ground.water} || made == ${Ground.street}) discard;
  float edge = edges(on).r;
  if (edge < 0.0) discard;
${litGlsl}  bool curb = wide < ${float(GRAVEL_LOOK.near)} && edge < max(${float(GRAVEL_LOOK.curb)}, 0.6 * wide);
  vec3 ink = curb ? vec3(0.62, 0.62, 0.58) : mix(vec3(0.36, 0.37, 0.39), vec3(0.5, 0.48, 0.44), diceOf(hash, 16));
  int glyph = curb ? '-' : dice < 0.22 ? ',' : dice < 0.5 ? '.' : dice < 0.58 ? ':' : ' ';
  put(glyph, glyph == ' ' ? vec3(0.0) : quiet(ink, 4.6) * tone, seen);
}
`);
