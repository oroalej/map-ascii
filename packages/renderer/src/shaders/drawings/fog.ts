/**
 * The dawn's fog in low places (drawings/fog.ts): the characters of the river's mist (life/mist.ts)
 * in larger and slower banks, over the fields and the open ground between and beside them. It hides
 * what grows low there, and never lies on a street, a roof or the water, which has its mist.
 */
import { FOG_BANKS, LOW, LOW_RING, mistGlsl } from '../../life/mist';
import { skyNoiseGlsl } from '../../life/sky';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { BAND, Ground, hungGlsl, placeGlsl } from './streets';

/** The ground that makes a place low, and the ground the fog lies on there. */
export const WET = [Ground.field, Ground.water, Ground.bed];
export const VEILED = [
  Ground.earth,
  Ground.grass,
  Ground.walk,
  Ground.yard,
  Ground.spot,
  Ground.field,
  Ground.bed,
];
/** Below this thickness, what grows there still shows through. */
const THIN = 0.6;
/** Whether `made` is one of these, in GLSL. */
const among = (grounds: readonly number[], made: string) =>
  `((${grounds.reduce((bits, ground) => bits | (1 << ground), 0)} >> ${made}) & 1) == 1`;

export const fogFragment = letters(
  drawingGlsl +
    placeGlsl +
    hungGlsl +
    /* glsl */ `
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
uniform bool u_afar;           // the streets are lines, which are drawn over it
uniform float u_share;         // how much of its thickness is the banks'
uniform float u_reach;         // how far to look for low ground, canvas px
${cellHashGlsl}
${skyNoiseGlsl}${mistGlsl(FOG_BANKS)}
float lowAt(vec2 at) {
  const vec2 ring[${LOW_RING.length}] = vec2[](${LOW_RING.map((to) => `vec2(${to.map((n) => n.toFixed(4)).join(', ')})`).join(', ')});
  float wet = 0.0;
  for (int i = 0; i < ${LOW_RING.length}; i++) {
    int made = madeAt(at + ring[i] * u_reach);
    if (${among(WET, 'made')}) wet++;
  }
  return min(wet / ${LOW.enough}.0, 1.0);
}
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  if (!(${among(VEILED, 'made')})) discard;
  low = lowAt(mid);
  if (low == 0.0) discard;
  if (!u_afar) {
    // As far as the characters of a kerb go; or, where a street is a band, those of an alley, whose
    // one line (streets.ts) can lie beside it.
    bool band = u_box.x > ${float(BAND)} * u_perMeter;
    if (inside(mid) > (band ? -0.4 : -0.65) * u_box.y) discard;
  }
  if (hung(mid) >= 0) discard;
  look(mid);
  share = u_share;
  ivec2 here = site();
  int glyph = mistPart(here, mid, u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep);
  // Every other character of every other row is where a field has its crops (trees.ts).
  if (glyph < 0 || (misted < ${THIN} && ((here.x | here.y) & 1) == 0)) discard;
  put(glyph, mistInk(), seen);
}
`,
);
