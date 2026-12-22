/**
 * One leaf of a tree's picture (crowns.ts): a pointed blade or a soft blob, with a character on it.
 * It writes what the tree layer (shaders/trees.ts) needs to light it later, not a color: the way it
 * faces (red and green), its tone (blue), how much of the pixel it covers (alpha), and its hue.
 */
import { CROWN } from '../crowns';
import { INK_COLUMNS, INK_ROWS, INK_SLOT } from './ink';

export const leafVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_at;     // its middle, the way it points, half its length; radii
layout(location = 1) in vec4 a_form;   // half its width, its character, and the way it faces
layout(location = 2) in vec4 a_look;   // tone; hue; how strong the character is; 1 for a blob
uniform float u_px;                    // a crown's radius in this picture, px
out vec2 v_on;                         // px from the leaf's middle, along it and across
flat out vec4 v_form;
flat out vec4 v_look;
flat out vec2 v_half;
void main() {
  v_half = vec2(a_at.w, a_form.x) * u_px;
  v_form = a_form;
  v_look = a_look;
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  v_on = q * (v_half + 1.0);
  float c = cos(a_at.z), s = sin(a_at.z);
  vec2 p = a_at.xy + mat2(c, s, -s, c) * v_on / u_px;
  gl_Position = vec4(p / ${CROWN.reach}, 0.0, 1.0);
}
`;

export const leafFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_on;
flat in vec4 v_form;
flat in vec4 v_look;
flat in vec2 v_half;
uniform sampler2D u_atlas;
layout(location = 0) out vec4 o_form;
layout(location = 1) out vec4 o_hue;
void main() {
  vec2 q = v_on / v_half;
  float cover;
  if (v_look.w > 0.5) cover = 1.0 - smoothstep(0.55, 1.0, length(q));
  else {
    // Broadest before its middle, and pointed at its tip.
    float t = clamp(q.x * 0.5 + 0.5, 0.0, 1.0);
    float wide = sqrt(max(1.0 - pow(abs(t * 1.9 - 0.8) / 1.1, 2.2), 0.0)) * (1.0 - 0.3 * t);
    cover = clamp((wide - abs(q.y)) * v_half.y + 0.5, 0.0, 1.0) * clamp(v_half.x - abs(v_on.x) + 0.5, 0.0, 1.0);
  }
  float tone = v_look.x;
  // One half of a leaf turns more to the light, and its rim is a little darker.
  float fold = v_look.w > 0.5 ? 0.0 : (q.y < 0.0 ? 0.16 : -0.1) - 0.25 * smoothstep(0.55, 1.0, abs(q.y));
  tone *= 1.0 + fold;
  int glyph = int(v_form.y + 0.5);
  if (glyph > 0) {
    float high = min(v_half.y * 1.05, v_half.x * 0.8);
    vec2 uv = v_on / (high * vec2(0.8, 1.0)) * 0.5 + 0.5;
    if (all(lessThan(abs(uv - 0.5), vec2(0.5)))) {
      vec2 at = (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + clamp(uv, 0.03, 0.97)) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0);
      float ink = textureLod(u_atlas, at, max(log2(${INK_SLOT[1]}.0 / (2.0 * high)), 0.0)).r;
      tone = mix(tone, min(tone * 2.6 + 0.12, 1.0), ink * v_look.z);
    }
  }
  if (cover < 0.004) discard;
  o_form = vec4(v_form.zw * 0.5 + 0.5, clamp(tone, 0.0, 1.0), cover);
  o_hue = vec4(v_look.y, 0.0, 0.0, cover);
}
`;
