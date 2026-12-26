/**
 * What every ground that somebody laid out starts from (grounds/): the characters over its sheet of
 * distances (grounds/sheet.ts), and how the shaders read that.
 */
import { REACH } from '../../grounds/sheet';
import { drawingGlsl } from '../drawings';
import { floodedGlsl, Ground, placeGlsl, UNDER } from '../drawings/streets';
import { float } from '../float';

export const sheetVertex = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 u_sheetBox;       // what the sheet covers, m
uniform vec2 u_ground;         // where the corner of the cells is among that
uniform vec2 u_meterStep;
uniform vec2 u_cell;
uniform vec2 u_shift;
uniform vec2 u_offset;
uniform vec2 u_box;
uniform vec2 u_slots;
void main() {
  vec2 at = mix(u_sheetBox.xy, u_sheetBox.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  vec2 px = (at - u_ground) / u_meterStep * u_cell - u_shift;
  gl_Position = vec4((px + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Before `main`: `edges` says how far inside each of the sheet's four a place is, m. */
export const sheetGlsl = /* glsl */ `${drawingGlsl}${placeGlsl}${floodedGlsl}
uniform sampler2D u_sheet;
uniform vec4 u_sheetBox;
uniform vec2 u_ground;
vec2 groundAt(vec2 at) { return u_ground + (at + u_shift) / u_cell * u_meterStep; }
vec4 edges(vec2 on) { return (textureLod(u_sheet, (on - u_sheetBox.xy) / (u_sheetBox.zw - u_sheetBox.xy), 0.0) - 0.5) * ${float(2 * REACH)}; }
// Which way one of them rises.
vec2 inward(vec2 on, int which) {
  vec2 x = vec2(1.5, 0.0);
  vec2 way = vec2(edges(on + x)[which] - edges(on - x)[which], edges(on + x.yx)[which] - edges(on - x.yx)[which]);
  return way / max(length(way), 0.001);
}
float diceOf(uint hash, int from) { return float(hash >> uint(from) & 255u) / 256.0; }
`;
/** At the start of `main`: nothing of it lies on a street, a roof or the water, or shows under a flood. */
export const startGlsl = /* glsl */ `  vec2 mid = middle(), on = groundAt(mid);
  int made = madeAt(mid);
  float d = inside(mid);
  if (d > 0.0 || (made != ${Ground.earth} && made != ${Ground.spot} && made != ${Ground.grass} && made != ${Ground.field})) discard;
  vec4 edge = edges(on);
`;
export const litGlsl = /* glsl */ `  look(mid);
  if (floodOn(mid, made, d) > ${float(UNDER.shore)}) discard;
  uint hash = cellHash(site() + 8800);
  float dice = diceOf(hash, 0), tone = 0.85 + 0.3 * diceOf(hash, 8), wide = u_box.x / u_perMeter;
`;
