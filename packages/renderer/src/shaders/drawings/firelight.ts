/**
 * What a house on fire lights at night (drawings/firelight.ts): every character round it that stands
 * still takes some of its color, the less of it the farther off. Nothing is put between them.
 */
import { float } from '../float';
import { asVec3, drawingGlsl } from '../drawings';
import { cellHashGlsl } from '../hash';

export const FIRELIT = {
  /** What is left of a character's red, green and blue right beside it: 2 is as bright as it can get. */
  color: [1.8, 0.72, 0.16],
  /** By how much it differs from one character to the next. */
  uneven: 0.4,
} as const;

export const firelightFragment = /* glsl */ `${drawingGlsl}${cellHashGlsl}
uniform vec4 u_fire;           // its middle and how far it reaches, canvas px, and how bright it is, 0-1
void main() {
  float far = distance(middle(), u_fire.xy) / u_fire.z;
  if (far >= 1.0) discard;
  float own = float(cellHash(site()) & 255u) / 255.0 - 0.5;
  float lit = u_fire.w * (1.0 - far * far) * (1.0 + ${float(FIRELIT.uneven)} * own);
  // It is counted twice (\`drawFirelight\`), so a half leaves a color as it is.
  o_pick = vec4(0.5 * mix(vec3(1.0), ${asVec3(FIRELIT.color)}, min(lit, 1.0)), 1.0);
}
`;
