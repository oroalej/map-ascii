/** How the shaders look up a building whose walls somebody described (drawings/facades.ts). */
import { FACADE_FACES } from '@atlas/shared';
import { FACE_STEP } from '../../drawings/facades';

export const knownGlsl = /* glsl */ `
uniform highp isampler2D u_known; // a row to a building, in the order of their features' indices
uniform int u_knownMany;
// Which row is of the feature with this index, or -1.
int knownAt(int id) {
  int low = 0, high = u_knownMany - 1;
  for (int i = 0; i < 11 && low <= high; i++) {
    int middle_ = (low + high) / 2, here = texelFetch(u_known, ivec2(0, middle_), 0).x;
    if (here == id) return middle_;
    if (here < id) low = middle_ + 1; else high = middle_ - 1;
  }
  return -1;
}
ivec4 knownOf(int row, int texel) { return row < 0 ? ivec4(0) : texelFetch(u_known, ivec2(texel, row), 0); }
vec3 colorOf(int rgb) { return vec3(rgb - 1 >> 16 & 255, rgb - 1 >> 8 & 255, rgb - 1 & 255) / 255.0; }
// The k-th letter of a sign (packSign): 0 for none, then as in SIGN_LETTERS.
int writtenAt(ivec4 sign_, int k) { return k < 0 || k >= sign_.w ? 0 : sign_[k / 5] >> (6 * (k % 5)) & 63; }
// Whether a wall that faces this way over the canvas is one of its fronts.
bool facing(int faces, vec2 out_) {
  for (int k = 0; k < ${FACADE_FACES}; k++) {
    int way = faces >> (6 * k) & 63;
    float turn = radians(float((way - 1) * ${FACE_STEP}));
    if (way > 0 && dot(out_, vec2(sin(turn), -cos(turn))) > 0.7) return true;
  }
  return faces == 0;
}
`;
