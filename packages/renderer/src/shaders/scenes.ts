/**
 * The scenes of the timeline (scenes.ts), a fragment a character: first the light and the dark that
 * fall on the map's characters, then the scene's own characters, as they are in `u_marks`.
 */
import { MAX_CLASSES } from '../classes';
import { On } from '../scenes/stage';
import { drawingGlsl } from './drawings';

/** What a draw of it is for. */
export const Pass = { light: 0, under: 1, over: 2 } as const;

export const sceneFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_marks;             // a color, and a character's number plus one
uniform sampler2D u_rules;             // where it shows (scenes/stage.ts On)
uniform sampler2D u_light;             // light to add, and how much is kept of what is there
uniform int u_pass;
uniform int u_grounds[${MAX_CLASSES}]; // which of On's grounds each class is
uniform float u_daylight;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 light = texelFetch(u_light, at, 0);
  if (u_pass == ${Pass.light}) {
    // Blended onto the color that is there, which keeps its character.
    o_pick = light;
    return;
  }
  vec4 mark = texelFetch(u_marks, at, 0);
  int glyph = int(mark.a * 255.0 + 0.5) - 1;
  int rule = int(texelFetch(u_rules, at, 0).r * 255.0 + 0.5);
  if (glyph < 0 || ((rule & ${On.under}) != 0) != (u_pass == ${Pass.under})) discard;
  int grounds = rule & ${On.roofs | On.land | On.water};
  if (grounds != 0 && (grounds & u_grounds[classAt(middle())]) == 0) discard;
  vec3 color = mark.rgb;
  if ((rule & ${On.lit}) == 0)
    color = min(color * mix(0.74, 1.0, u_daylight) * mix(0.35, 1.0, light.a) + color * light.rgb, vec3(1.0));
  put(glyph, color, vec4(0.0));
}
`;
