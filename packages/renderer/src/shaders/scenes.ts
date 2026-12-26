/**
 * The scenes of the timeline (scenes.ts), a fragment a character: first the light and the dark that
 * fall on the map's characters, then the scene's own characters, as they are in `u_marks`.
 */
import { classId, MAX_CLASSES } from '../classes';
import { LIFE_OCCLUDERS } from '../life/surface-visibility';
import { MIDDLE, On } from '../scenes/stage';
import { SUB } from '../glyphs/select';
import { skyNoiseGlsl } from '../life/sky';
import { asVec3, drawingGlsl } from './drawings';
import { cloudyGlsl, SHADED } from './drawings/clouds';
import { cellHashGlsl } from './hash';
import { leaningGlsl, tiltGlsl } from './tilt';

/** What a draw of it is for. */
export const Pass = { light: 0, under: 1, over: 2 } as const;

export const sceneFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_marks;             // a color, and a character's number plus one
uniform sampler2D u_rules;             // where it shows (scenes/stage.ts On)
uniform sampler2D u_hearts;            // how far on whoever it is part of has their middle
uniform sampler2D u_crowns;            // the sub-cells with the trees' crowns, whoever draws them
uniform sampler2D u_light;             // light to add, and how much is kept of what is there
uniform sampler2D u_subAttr;           // how high what is there is
uniform int u_pass;
uniform int u_grounds[${MAX_CLASSES}]; // which of On's grounds each class is
uniform float u_daylight;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudyGlsl}
${tiltGlsl}${leaningGlsl}
// Whether a tree is over a character.
bool covered(ivec2 at) {
  if (u_tilt.z > 0.0) return seenIn(at).leaves;
  vec2 middle = vec2(at) * u_box - u_offset + 0.5 * u_box;
  int cls = classAt(middle);
  if (${LIFE_OCCLUDERS.map((id) => `cls == ${id}`).join(' || ')}) return true;
  vec2 sub = (middle + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return int(texelFetch(u_crowns, clamp(ivec2(sub), ivec2(0), textureSize(u_crowns, 0) - 1), 0).r * 255.0 + 0.5) == ${classId('tree_crown')};
}
// Which of On's grounds a place is: a school's own, which are no building, are land.
int groundAt(vec2 at) {
  int ground = u_grounds[classAt(at)];
  if (ground != ${On.roofs}) return ground;
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_subAttr, clamp(ivec2(sub), ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r > 0.0 ? ground : ${On.land};
}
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
  bool over = (rule & ${On.over}) != 0;
  if (glyph < 0 || over != (u_pass == ${Pass.over})) discard;
  // Nobody is half there: they show while their middle does.
  ivec2 heart = at + ivec2(texelFetch(u_hearts, at, 0).rg * 255.0 + 0.5) - ${MIDDLE};
  bool stands = (rule & ${On.stands}) != 0;
  if (!over && !stands && (covered(heart) || ((rule & ${On.roofs}) == 0 && behindHouse(heart, 0.0)))) discard;
  // What stands is seen farther out than its foot, and goes by what is in front of it there: leaves, and
  // what is higher than it is. By how far out it is one knows how high that is, but for a character.
  if (stands) {
    vec2 out_ = (vec2(at - heart)) * u_box, from = middle() - u_tilt.xy;
    float raised = (length(out_) + 0.75 * u_box.y) / max(length(from), 1.0) / u_tilt.z;
    if (covered(at) || behindHouse(at, raised)) discard;
  }
  int grounds = rule & ${On.roofs | On.land | On.water};
  vec2 foot = middle();
  if (stands) foot += vec2(heart - at) * u_box;
  else if (u_tilt.z > 0.0) foot -= vec2(seenIn(at).by) * u_box;
  if (grounds != 0 && (grounds & groundAt(foot)) == 0) discard;
  vec3 color = mark.rgb;
  if ((rule & ${On.lit}) == 0) {
    color = min(color * mix(0.74, 1.0, u_daylight) * mix(0.35, 1.0, light.a) + color * light.rgb, vec3(1.0));
    // All of whoever is in a cloud's shadow is dimmer, by where their middle is.
    vec2 stands = (vec2(heart) + 0.5) * u_box - u_offset;
    color *= mix(vec3(1.0), ${asVec3(SHADED.life)}, u_cloudDepth * cloudedAt(u_meterOrigin + (stands + u_shift) / u_cell * u_meterStep));
  }
  put(glyph, color, vec4(0.0));
}
`;
