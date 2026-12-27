import { LABEL_BOX, VIS_STEPS } from '../labels';
import { float } from './float';

/** Batched glyph quads for whole street names rotated in screen pixels (labels.ts `rotatedLabelVertices`). */
export const labelVertex = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in float a_code;
uniform vec2 u_size;
uniform vec2 u_shift;
out vec2 v_uv;
flat out int v_code;
flat out float v_shown;
void main() {
  vec2 p = (a_position - u_shift) / u_size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  v_uv = a_uv;
  int code = int(a_code + 0.5);
  v_code = code / ${VIS_STEPS};
  v_shown = float(code % ${VIS_STEPS}) / ${float(VIS_STEPS - 1)};
}`;
/** The street shows through the halo, dimmed, but for a rim round each stroke, as under any other name (ascii.ts). */
export const labelFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv;
flat in int v_code;
flat in float v_shown;
uniform sampler2D u_atlas;
uniform vec2 u_cell;
uniform float u_dpr;
uniform int u_columns;
uniform vec3 u_color;
uniform vec3 u_background;
out vec4 o_color;
float inkAt(vec2 at) {
  if (v_code == 0 || any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, u_cell))) return 0.0;
  vec2 slot = vec2(v_code % u_columns, v_code / u_columns) * u_cell;
  return texture(u_atlas, (slot + clamp(at, vec2(0.5), u_cell - 0.5)) / vec2(textureSize(u_atlas, 0))).r;
}
void main() {
  vec2 at = v_uv * u_cell;
  // Turned letters lose some of their ink between the pixels.
  float ink = min(1.3 * inkAt(at), 1.0), rim = ink;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.7853982;
    rim = max(rim, inkAt(at + ${float(LABEL_BOX.rim)} * u_dpr * vec2(cos(angle), sin(angle))));
  }
  o_color = vec4(mix(u_background, u_color, ink), v_shown * max(${float(1 - LABEL_BOX.dim)}, rim));
}`;
