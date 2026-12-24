/**
 * What the ASCII drawings share (drawings.ts): fragment shaders that run once a character, over the
 * characters the ground was given (shaders/ascii.ts), and put one of their own there or leave it.
 */
import { SUB } from '../glyphs/select';
import { moonlitGlsl } from '../life/moon';
import { SCENE } from '../scene';
import { LETTERS } from './ascii';

/** A character as the shaders name it. Printable ASCII only: that is all the atlas holds. */
export const letter = (character: string): number => {
  const index = LETTERS.indexOf(character);
  if (index < 0) throw new Error(`"${character}" is not a character of the map`);
  return index;
};

/** A color as the shaders write it. */
export const asVec3 = (color: readonly number[]) =>
  `vec3(${color.map((part) => part.toFixed(3)).join(', ')})`;

/** A shader's source where a character in quotes is its number in the atlas. */
export const letters = (source: string) =>
  source.replace(/'(.)'/g, (_, character: string) => `${letter(character)}`);

/** Every fragment shader of a drawing starts with this; `drawingUniforms` sets what it asks for. */
export const drawingGlsl = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_scene;
uniform sampler2D u_subClass;
uniform vec2 u_size;           // the scene, in its own px
uniform vec2 u_box;            // a character's box, canvas px
uniform vec2 u_offset;         // how far into the first one the screen's corner is
uniform ivec2 u_base;          // which one on the ground that is
uniform vec2 u_shift;          // the cells' own grid, canvas px
uniform vec2 u_cell;
uniform float u_perMeter;      // canvas px in a meter
uniform bool u_focus;          // the legend has something in focus: the scene is opaque only there
uniform vec3 u_accent;
out vec4 o_pick;
// The middle of the character this fragment is, in canvas px from the top left.
vec2 middle() { return floor(gl_FragCoord.xy) * u_box - u_offset + 0.5 * u_box; }
// The same character on the ground, whatever the pan: for anything scattered.
ivec2 site() { return (u_base + ivec2(gl_FragCoord.xy)) & 4095; }
// The lit scene there, and in alpha how opaque it is; lod 0 is two canvas px, each step doubles it.
vec4 sceneAt(vec2 at, float lod) {
  return textureLod(u_scene, vec2(at.x, u_size.y * ${SCENE}.0 - at.y) / (u_size * ${SCENE}.0), lod);
}
float lightOf(vec3 color) {
  return max(dot(color, vec3(0.32, 0.55, 0.13)), 0.7 * max(color.r, max(color.g, color.b)));
}
int classAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return int(texelFetch(u_subClass, clamp(ivec2(sub), ivec2(0), textureSize(u_subClass, 0) - 1), 0).r * 255.0 + 0.5);
}
${moonlitGlsl}
// A firework's sparks are over everything (shaders/ascii.ts).
bool sparked(vec4 seen) { return !u_focus && seen.a < 0.9; }
// Put a character here, in a color as bright as it should look.
void put(int glyph, vec3 color, vec4 seen) {
  if (u_focus) color = seen.a > 0.4 ? u_accent * max(0.6, max(color.r, max(color.g, color.b))) : color * 0.35;
  o_pick = vec4(color, float(glyph + 128) / 255.0);
}
`;
