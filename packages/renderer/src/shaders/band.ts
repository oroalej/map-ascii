/**
 * A river from afar (characters.ts `bandShows`): one calm band, where up close it is waves between two
 * banks. A character that covers this much ground is of the river as soon as any of it is, so that the
 * band has no gap wherever the water is narrower than that. Trees keep off it; streets go over it.
 */
import { classId } from '../classes';
import { SUB } from '../glyphs/select';
import { float } from './float';

/** Only a river's own water and bed are marked so high in the cells: its line past those isn't (shaders/cell.ts). */
export const OWN = 0.85;

/** Whether what a texel of the cells' classes holds is a river's own water. */
export const riverGlsl = /* glsl */ `
bool ofRiver(vec4 is) {
  int cls = int(is.r * 255.0 + 0.5);
  return is.g > ${float(OWN)} && (cls == ${classId('water_area')} || cls == ${classId('water_river')});
}
`;

/**
 * `inBand(classes, corner)`: whether the character with this corner, canvas px, is of the band, by the
 * sub-cells in each half of each third of it. Asks for `u_box`, `u_shift` and `u_cell` as well.
 */
export const bandGlsl = /* glsl */ `
uniform bool u_band;           // rivers are bands from here
${riverGlsl}
bool inBand(sampler2D classes, vec2 corner) {
  if (!u_band) return false;
  ivec2 last = textureSize(classes, 0) - 1;
  for (int i = 0; i < 6; i++) {
    vec2 at = corner + (vec2(i & 1, i >> 1) + 0.5) * u_box / vec2(2.0, 3.0);
    ivec2 sub = ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0));
    if (ofRiver(texelFetch(classes, clamp(sub, ivec2(0), last), 0))) return true;
  }
  return false;
}
`;
