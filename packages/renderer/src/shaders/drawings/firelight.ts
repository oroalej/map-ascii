/**
 * What a house on fire lights at night (drawings/firelight.ts): every character round it that stands
 * still takes some of its color, the less of it the farther off. Nothing is put between them.
 */
import { float } from '../float';
import { asVec3, drawingGlsl } from '../drawings';
import { cellHashGlsl } from '../hash';
import { leaningGlsl, tiltGlsl } from '../tilt';

export const FIRELIT = {
  /** What is left of a character's red, green and blue right beside it: 2 is as bright as it can get. */
  color: [1.8, 0.72, 0.16],
  /** By how much it differs from one character to the next. */
  uneven: 0.4,
} as const;

/** So many burn at a time at most (fire/all.ts). */
export const MOST_FIRES = 4;

export const firelightFragment = /* glsl */ `${drawingGlsl}${cellHashGlsl}${tiltGlsl}${leaningGlsl}
uniform vec4 u_fires[${MOST_FIRES}];       // the middle of each and how far it reaches, canvas px, and how bright it is, 0-1
void main() {
  vec2 at = middle();
  // A building that leans is as near to it as where it stands.
  if (u_tilt.z > 0.0) at -= vec2(seenIn(ivec2(gl_FragCoord.xy)).by) * u_box;
  // Between two of them it is as the brighter one has it.
  float lit = 0.0;
  for (int i = 0; i < ${MOST_FIRES}; i++) {
    float far = distance(at, u_fires[i].xy) / max(u_fires[i].z, 1.0);
    lit = max(lit, u_fires[i].w * (1.0 - far * far));
  }
  if (lit <= 0.0) discard;
  float own = float(cellHash(site()) & 255u) / 255.0 - 0.5;
  lit *= 1.0 + ${float(FIRELIT.uneven)} * own;
  // It is counted twice (\`drawFirelight\`), so a half leaves a color as it is.
  o_pick = vec4(0.5 * mix(vec3(1.0), ${asVec3(FIRELIT.color)}, min(lit, 1.0)), 1.0);
}
`;
