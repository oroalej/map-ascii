/**
 * Lightning on what is wet (drawings/sheen.ts): the river, flooded streets and wet roofs throw its light
 * back, and so do puddles and wet paving here and there, while earth, grass and leaves only turn pale
 * (shaders/ascii.ts `flashed`). It is laid over the colors of the characters that are there, as strong
 * as the flash is: nothing lights up that doesn't do so with it. Water has little there to be lit, so
 * its waves turn into fuller characters for that moment, which no rain hides.
 */
import { MAX_CLASSES } from '../../classes';
import { showerGlsl } from '../../life/cloudburst';
import { overRainGlsl } from '../ascii';
import { drawingGlsl, letter } from '../drawings';
import { float } from '../float';
import { leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { Built } from './roofs';
import { Ground, wetGlsl } from './streets';

/**
 * How much of the light each throws back, 0-1: everywhere, and in some of its characters, of which a
 * wave, a rib or a puddle has as large a share.
 */
export const SHEEN = {
  water: { all: 0.8, some: 1, share: 0.55 },
  flood: { all: 0.7, some: 1, share: 0.4 },
  roof: { all: 0.12, some: 0.8, share: 0.26 },
  paving: { all: 0.08, some: 0.8, share: 0.14 },
} as const;
const of = ({ all, some, share }: (typeof SHEEN)[keyof typeof SHEEN]) =>
  `vec3(${[all, some, share].map(float).join(', ')})`;

export const sheenFragment = /* glsl */ `${drawingGlsl}
${wetGlsl}${showerGlsl}${tiltGlsl}${leaningGlsl}
uniform vec4 u_look[${MAX_CLASSES}]; // what of \`Built\` each class is, in its alpha
uniform int u_made[${MAX_CLASSES}];  // and what of \`Ground\`
uniform float u_wet;
uniform float u_flash;         // 0-1: how bright the lightning is
uniform bool u_waves;          // the waves' own characters, or the light on all the rest
${overRainGlsl}
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec2 mid = middle();
  int cls = classAt(mid), built = int(u_look[cls].a + 0.5), made = u_made[cls];
  bool roof = built == ${Built.roof} || built == ${Built.slab} || built == ${Built.part};
  if (u_tilt.z > 0.0) {
    Seen seen = seenIn(slot);
    if (seen.leaves || seen.what > ${Shown.roof}) discard;
    // Where a building stands and none is seen is its yard.
    if (seen.what == ${Shown.roof}) roof = true;
    else if (roof) discard;
    mid -= vec2(seen.by) * u_box;
  }
  bool street = made == ${Ground.street};
  bool paved = !roof && (street || made == ${Ground.paving} || made == ${Ground.walk} || made == ${Ground.parking} || made == ${Ground.court});
  float wet = max(u_wet, soakedAt(mid));
  vec3 sheen;
  bool water = false;
  // Which of its characters are the bright ones: a few side by side on a wave or a rib.
  ivec2 part = site();
  if (roof) sheen = ${of(SHEEN.roof)} * vec3(wet, wet, 1.0);
  else if (made == ${Ground.water}) {
    sheen = ${of(SHEEN.water)};
    water = true;
  }
  else if (street && floodAt(metersAt(mid)).x > 0.02) {
    sheen = ${of(SHEEN.flood)};
    water = true;
  }
  else if (paved) sheen = ${of(SHEEN.paving)} * vec3(wet, wet, 1.0);
  else discard;
  part.x = (part.x + int(cellHash(ivec2(part.y, 31)) & 7u)) >> (paved ? 0 : 2);
  bool bright = float(cellHash(part + ivec2(57, 233)) & 1023u) / 1024.0 < sheen.z;
  if (u_waves != (water && bright)) discard;
  if (u_waves) {
    uint die = cellHash(site() + ivec2(83, 7)) & 7u;
    int glyph = die < 4u ? ${letter('=')} : die < 5u ? ${letter('~')} : ${letter('#')};
    vec4 seen = sceneAt(mid, 2.0);
    put(overRain(glyph), mix(seen.rgb, vec3(1.0), u_flash), seen);
    return;
  }
  o_pick = vec4(0.97, 0.99, 1.0, u_flash * (bright ? sheen.y : sheen.x));
}
`;
