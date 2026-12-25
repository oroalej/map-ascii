/**
 * Dry leaves on the roofs that a large tree hangs over (life/roof-leaves.ts), a quad a tree: heaps
 * along the eaves and in the corners of a slab, a few strewn about. Where buildings lean they lie on
 * their roofs as these are drawn.
 */
import { utilitySeed } from '@atlas/shared';
import { DRIFTS } from '../../life/drifts';
import { ROOF_LEAVES } from '../../life/roof-leaves';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { SCENE } from '../../scene';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { treePlaceGlsl } from '../trees';
import { fallenGlsl, shedGlsl } from './drifts';
import { builtGlsl } from './roofs';

/** What makes their heaps uneven: a lattice cell of some 2.6 m. */
const HEAP = { cells: Math.round(SKY.wrap / 2.6), seed: utilitySeed('drift:roof') } as const;

export const roofLeavesVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_size;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform vec2 u_lay;                    // the way the season's wind blows: x east, y south
uniform float u_season;                // 0-1: how dry it is
flat out vec4 v_tree;                  // its trunk, canvas px, its radius and its height, m
flat out vec2 v_shed;                  // how much of it lies there, and how many of its leaves have turned
flat out vec3 v_turned;                // what they turn
${shedGlsl}${tiltGlsl}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  Tree tree = placeTree();
  vec4 now = treeNow(tree.kind, tree.seed);
  float radius = tree.radius / u_perMeter;
  float shed = shedOf(now, tree.kind) * smoothstep(${float(ROOF_LEAVES.crown[0])}, ${float(ROOF_LEAVES.crown[1])}, radius);
  if (shed <= ${float(DRIFTS.least)}) return;
  vec2 canvas = u_size * ${SCENE}.0, blown = 0.5 * ${float(ROOF_LEAVES.blown)} * u_perMeter * u_lay, heart = tree.trunk + blown;
  // A roof that leans takes them along, by no more than one as high as the highest it lies on.
  float lean = leanOf(raisedOf(a_tree.w + ${float(ROOF_LEAVES.over)}));
  vec2 size = vec2(tree.radius + ${float(ROOF_LEAVES.spill)} * u_perMeter) + abs(blown) + u_box + abs(heart - u_tilt.xy) * lean / (1.0 - lean);
  if (min(heart.x + size.x, heart.y + size.y) < 0.0 || heart.x - size.x > canvas.x || heart.y - size.y > canvas.y) return;
  v_tree = vec4(tree.trunk, radius, a_tree.w);
  v_shed = vec2(shed, now.z);
  v_turned = tree.kind >= 0 ? dyeOf(u_dyes[tree.kind].y) : vec3(0.0);
  vec2 at = heart + (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * size;
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const roofLeavesFragment = letters(/* glsl */ `${drawingGlsl}${builtGlsl}
flat in vec4 v_tree;
flat in vec2 v_shed;
flat in vec3 v_turned;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_lay;
uniform vec3 u_air;            // the color the hour gives everything
uniform float u_wet;
uniform int u_wakeCount;       // where fewer lie (life/drifts.ts \`WakePoint\`), canvas px
uniform vec4 u_wakes[${DRIFTS.wakes}];
${cellHashGlsl}${skyNoiseGlsl}${tiltGlsl}${leaningGlsl}${fallenGlsl}
void main() {
  vec2 mid = middle();
  ivec2 slot = ivec2(gl_FragCoord.xy);
  if (sparked(sceneAt(mid, 2.5))) discard;
  if (u_tilt.z > 0.0) {
    Seen shown = seenIn(slot);
    if (shown.what != ${Shown.roof}) discard;
    slot -= shown.by;
    mid -= vec2(shown.by) * u_box;
  }
  vec2 off = (mid - v_tree.xy) / u_perMeter;
  float past = length(off - u_lay * clamp(dot(off, u_lay), 0.0, ${float(ROOF_LEAVES.blown)})) - v_tree.z;
  float much = v_shed.x * (1.0 - smoothstep(0.3 * ${float(ROOF_LEAVES.spill)}, ${float(ROOF_LEAVES.spill)}, past));
  uint h = cellHash(((u_base + slot) & 4095) + ivec2(457, 83));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  if (dice.x >= much) discard;
  float high = highAt(subOf(mid));
  if (high <= 0.0 || high > v_tree.w + ${float(ROOF_LEAVES.over)}) discard;
  bool eaves = false;
  vec2 rim = max(vec2(${float(ROOF_LEAVES.eaves)} * u_perMeter), u_box);
  for (int i = 0; i < 4 && !eaves; i++) eaves = !stands(mid + rim * (i < 2 ? vec2(float(i * 2 - 1), 0.0) : vec2(0.0, float(i * 2 - 5))), high);
  float heap = smoothstep(0.3, 0.7, skyNoise(u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep, ${HEAP.cells}, ${HEAP.seed}u));
  float deep = eaves ? 0.3 + 0.6 * heap : 0.04 + 0.42 * heap * heap;
  for (int i = 0; i < u_wakeCount; i++) {
    float far = distance(mid, u_wakes[i].xy) / u_perMeter, age = u_wakes[i].z, reach = u_wakes[i].w;
    deep *= 1.0 - 0.95 * smoothstep(0.0, 0.4, age) * (1.0 - smoothstep(0.15, 1.0, age / ${float(DRIFTS.settles)})) * (1.0 - smoothstep(0.7 * reach, reach + 0.4, far));
  }
  if (dice.x >= deep * much) discard;
  float one = dice.y + 0.55 * (1.0 - smoothstep(0.1, 0.6, deep * much)) + 0.4 * u_wet;
  vec4 seen = sceneAt(mid, 2.5);
  vec3 ink = fallenInk(dice.z, v_shed.y, v_turned) * (0.82 + 0.3 * dice.w) * (1.0 - 0.42 * u_wet);
  put(fallenGlyph(one), ink * moonlit(u_air, lightOf(seen.rgb)) * mix(0.6, 1.0, smoothstep(0.06, 0.5, lightOf(seen.rgb))), seen);
}
`);
