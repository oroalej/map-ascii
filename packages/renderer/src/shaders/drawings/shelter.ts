/**
 * How deep in the shelter of a roof or a tree each character of the ground is (drawings/shelter.ts),
 * 0-1: what the shadows' casts (shaders/shadows.ts) would shade if the light came as the rain falls.
 * Drawn with their vertex shader, one fragment a character, blended by MAX.
 */
import { reachedGlsl, SHELTER } from '../../life/shelter';
import { float } from '../float';
import { castVertex } from '../shadows';

export const shelterVertex = castVertex;

export const shelterFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_at;                  // m along the fall and across it, from the wall's start or the trunk
flat in vec2 v_wall;
flat in vec4 v_long;
flat in vec4 v_leaf;
uniform int u_cast;
uniform vec3 u_fall;
out vec4 o_deep;
void main() {
  float deep;
  if (u_cast == 0) {
    // Under the eaves, though the wind drives it in there; and behind the wall, the higher the closer.
    float wide = length(v_wall), away = length(v_at - v_wall * clamp(dot(v_at, v_wall) / (wide * wide), 0.0, 1.0));
    bool behind = v_wall.y > 0.0;
    deep = ${float(SHELTER.under)} * (1.0 - away / min(v_long.z, ${float(SHELTER.eave)})) * (behind ? 1.0 : 1.0 - min(u_fall.z, 1.0));
    float from = behind ? v_at.x - v_wall.x * v_at.y / v_wall.y : -1.0;
    if (from >= 0.0 && v_at.y >= 0.0 && v_at.y <= v_wall.y) deep = max(deep, 1.0 - from / v_long.x);
  } else {
    // A crown keeps it off best in the middle, and one without leaves hardly does.
    vec2 off = vec2((v_at.x - v_long.x) / v_long.y, v_at.y / v_long.z);
    deep = (1.0 - dot(off, off)) * v_leaf.w * (v_leaf.z > 0.5 ? ${float(SHELTER.palm)} : 1.0);
  }
  if (deep <= 0.0) discard;
  o_deep = vec4(deep, 0.0, 0.0, 1.0);
}
`;

/** Needs `drawingGlsl` before it, and `shelterUniforms`. */
export const shelterGlsl = /* glsl */ `
uniform sampler2D u_shelter;
uniform float u_under;         // 0-1: how far the rain has got under the trees and the roofs
${reachedGlsl}
// How much of the rain reaches a place, 0-1.
float openAt(vec2 at) {
  if (u_under >= 1.0) return 1.0;
  ivec2 slot = ivec2(floor((at + u_offset) / u_box)), most = textureSize(u_shelter, 0) - 1;
  // Its rows go up, as in any picture drawn with the casts.
  return reached(texelFetch(u_shelter, clamp(ivec2(slot.x, most.y - slot.y), ivec2(0), most), 0).r, u_under);
}
`;
