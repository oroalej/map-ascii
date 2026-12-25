/**
 * Dry leaves on the ground (drawings/drifts.ts), a quad a tree that has shed some: a few under it and
 * about it, and along the curbs the drifts the wind has made of them. Each character of the ground
 * keeps its own dice, so more of them come one by one, and none moves when the map does. They lie on
 * bare ground and asphalt only, which the characters that are already there tell: a curb, paint, a
 * puddle or a plant shows.
 */
import { utilitySeed } from '@atlas/shared';
import { DRIFTS, driftGlsl } from '../../life/drifts';
import { gustGlsl } from '../../life/gusts';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { SCENE } from '../../scene';
import { drawingGlsl, letters } from '../drawings';
import { cellHashGlsl } from '../hash';
import { treePlaceGlsl } from '../trees';
import { BAND, Ground, placeGlsl } from './streets';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const cells = (meters: number) => Math.round(SKY.wrap / meters);

/** How they lie. */
const LIE = {
  /** The heaps along a curb, and what makes their rims uneven: lattice cells some m apart. */
  heaps: cells(4.5),
  rims: cells(1.4),
  heap: utilitySeed('drift:heap'),
  rim: utilitySeed('drift:rim'),
  /**
   * How many characters of the street about a tree have a stray leaf, of the ground under it and
   * right over the curb; and of the drifts where a street is a band without curbs.
   */
  stray: 0.05,
  under: 0.36,
  over: 0.16,
  band: 0.85,
  /** How far beyond the crown those on open ground lie, m, and how far from the street those over the curb. */
  about: 4,
  kerb: 1.4,
  /** The most of any of these. */
  deepest: 1.3,
} as const;

/** What a vehicle does to them: how many it takes along, and how many land beside its way, 0-1. */
const WAKE = { gone: 0.94, thrown: 0.3 } as const;

/** How much a tree has shed that still lies there, 0-1, in the vertex shaders of both. Needs `u_season`. */
export const shedGlsl = /* glsl */ `
float shedOf(vec4 now, int kind) {
  float shed = u_season * min(1.0, (1.0 - now.y) / ${float(DRIFTS.bare)});
  return fluffy(kind) ? shed * ${float(DRIFTS.fluff)} : shed;
}
`;
/** What a fallen leaf looks like, on the ground and on a roof (roof-leaves.ts). */
export const fallenGlsl = /* glsl */ `
// Whole heaps are close together, and about them lie single ones: 0 in the thick of them, up to 1.5.
int fallenGlyph(float one) { return one < 0.36 ? '%' : one < 0.62 ? '&' : one < 0.86 ? '*' : one < 1.08 ? ';' : one < 1.3 ? ',' : '''; }
// Tan, gold and brown, and what its own have turned, gone dull.
vec3 fallenInk(float dice, float share, vec3 turned) {
  vec3 ink = dice < 0.28 ? vec3(0.84, 0.5, 0.2) : dice < 0.48 ? vec3(0.95, 0.7, 0.32) : dice < 0.68 ? vec3(0.7, 0.42, 0.2) : dice < 0.86 ? vec3(0.88, 0.72, 0.5) : vec3(0.78, 0.33, 0.15);
  return fract(dice * 7.3) < 0.75 * share ? mix(turned, vec3(0.7, 0.42, 0.2), 0.3) : ink;
}
`;

export const driftVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_size;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform vec2 u_lay;                    // the way the season's wind blows: x east, y south
uniform float u_season;                // 0-1: how dry it is
uniform int u_wakeCount;
uniform vec4 u_wakes[${DRIFTS.wakes}];
flat out vec3 v_tree;                  // its trunk, canvas px, and its radius, m
flat out vec2 v_shed;                  // how much of it lies there, and how many of its leaves have turned
flat out vec3 v_turned;                // what they turn
flat out int v_woken;                  // whether a vehicle has just been here
${shedGlsl}void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  Tree tree = placeTree();
  vec4 now = treeNow(tree.kind, tree.seed);
  float shed = shedOf(now, tree.kind);
  if (shed <= ${float(DRIFTS.least)}) return;
  vec2 canvas = u_size * ${SCENE}.0, heart = tree.trunk + 0.5 * ${float(DRIFTS.blown)} * u_perMeter * u_lay;
  vec2 size = vec2(tree.radius + ${float(DRIFTS.spill)} * u_perMeter) + 0.5 * ${float(DRIFTS.blown)} * u_perMeter * abs(u_lay) + u_box;
  if (min(heart.x + size.x, heart.y + size.y) < 0.0 || heart.x - size.x > canvas.x || heart.y - size.y > canvas.y) return;
  v_tree = vec3(tree.trunk, tree.radius / u_perMeter);
  // The first come one by one.
  v_shed = vec2(shed * smoothstep(${float(DRIFTS.least)}, ${float(3 * DRIFTS.least)}, shed), now.z);
  v_turned = tree.kind >= 0 ? dyeOf(u_dyes[tree.kind].y) : vec3(0.0);
  v_woken = 0;
  for (int i = 0; i < u_wakeCount; i++) {
    vec2 off = abs(u_wakes[i].xy - heart) - (u_wakes[i].w + 2.0) * u_perMeter;
    if (off.x < size.x && off.y < size.y) v_woken = 1;
  }
  vec2 at = heart + (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * size;
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const driftFragment = letters(/* glsl */ `${drawingGlsl}${placeGlsl}
flat in vec3 v_tree;
flat in vec2 v_shed;
flat in vec3 v_turned;
flat in int v_woken;
uniform sampler2D u_picks;     // the ground's characters under them
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_lay;
uniform float u_wet;
uniform int u_wakeCount;       // where vehicles have been through them (life/drifts.ts \`WakePoint\`), canvas px
uniform vec4 u_wakes[${DRIFTS.wakes}];
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}${driftGlsl}${fallenGlsl}
void main() {
  vec2 mid = middle(), off = (mid - v_tree.xy) / u_perMeter;
  // How far past its crown, m, or past where the wind has carried them from there.
  float past = length(off - u_lay * clamp(dot(off, u_lay), 0.0, ${float(DRIFTS.blown)})) - v_tree.z;
  float near = driftThins(past), much = v_shed.x * near;
  uint h = cellHash(site() + ivec2(311, 57));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  // Most of its quad is far from any street, and has none.
  if (dice.x >= ${float(LIE.deepest)} * much) discard;
  float d = inside(mid);
  bool street = d > 0.0;
  if (!street && past > ${float(LIE.about)} && d < -${float(LIE.kerb)} * u_perMeter) discard;
  vec4 was = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  int lies = int(was.a * 255.0 + 0.5) & 127, made = madeAt(mid);
  // A gap between two bars of a crossing is black.
  bool bare = lies == ' ' ? max(was.r, max(was.g, was.b)) > 0.0 : lies == '.' || lies == ',' || lies == ':' || lies == ''' || lies == ';' || lies == '*';
  if (!street) {
    // Grass that bends in a gust shows no less of them, nor do the joints of paving.
    bool stroke_ = lies == '|' || lies == '/' || lies == '\\';
    if (made == ${Ground.grass} || made == ${Ground.earth} || made == ${Ground.spot}) bare = bare || stroke_ || lies == '"' || lies == 'v' || lies == '~';
    else if (made == ${Ground.paving}) bare = bare || lies == '|' || lies == '_';
    else bare = bare && (made == ${Ground.walk} || made == ${Ground.yard});
  }
  if (!bare) discard;
  look(mid);

  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  float uneven = mix(skyNoise(meters, ${LIE.rims}, ${LIE.rim}u), skyNoise(meters, ${LIE.heaps}, ${LIE.heap}u), 0.68);
  // How deep they lie here, whichever tree has shed them.
  float heap = smoothstep(0.28, 0.72, uneven), deep = 0.0;
  vec2 r = vec2(0.6 * u_box.x, 0.0);
  vec2 n = vec2(inside(mid + r) - inside(mid - r), inside(mid + r.yx) - inside(mid - r.yx));
  n /= max(length(n), 0.001);
  float pace = dot(abs(n), u_box);
  // A drift is right at its curb, thicker where the wind blows against that; at least a character.
  bool band = u_box.x > ${float(BAND)} * u_perMeter;
  float lee = driftLee(-dot(n, u_lay));
  if (street) {
    float wide = ${float(DRIFTS.band)} * lee * (0.55 + 0.75 * heap);
    float in_ = d < (band ? 1.0 : 1.5) * pace ? 0.0 : d / u_perMeter;
    if (madeAt(mid - n * (d + 0.9 * pace)) != ${Ground.parking})
      deep = lee * (0.42 + 0.85 * heap) * (1.0 - smoothstep(0.5 * wide, wide, in_)) * (band ? ${float(LIE.band)} : 1.0);
    deep = max(deep, ${float(LIE.stray)});
  } else {
    deep = ${float(LIE.under)} * (0.3 + heap) * (1.0 - smoothstep(-0.4 * v_tree.z, ${float(LIE.about)}, past));
    if (!band && d > -${float(LIE.kerb)} * u_perMeter) deep = max(deep, ${float(LIE.over)} * lee * (0.4 + heap));
  }

  // Where a vehicle has been through, most have flown up, and some come down beside its way.
  float swept = 0.0, thrown = 0.0;
  for (int i = 0; i < u_wakeCount * v_woken; i++) {
    float far = distance(mid, u_wakes[i].xy) / u_perMeter, age = u_wakes[i].z, reach = u_wakes[i].w;
    float come = smoothstep(0.0, 0.4, age);
    swept = max(swept, come * (1.0 - smoothstep(0.15, 1.0, age / ${float(DRIFTS.settles)})) * (1.0 - smoothstep(0.7 * reach, reach + 0.4, far)));
    thrown = max(thrown, come * (1.0 - smoothstep(0.1, 0.6, age / ${float(DRIFTS.settles)})) * smoothstep(0.7 * reach, reach, far) * (1.0 - smoothstep(reach + 0.5, reach + 2.0, far)));
  }
  float dryness = 1.0 - u_wet, lifted = ${float(WAKE.gone)} * swept * (0.3 + 0.7 * dryness);
  deep = max(deep * (1.0 - lifted), ${float(WAKE.thrown)} * thrown * dryness * (1.0 - swept));

  if (dice.x >= deep * much) discard;
  float one = dice.y + 0.55 * (1.0 - smoothstep(0.1, 0.6, deep * much));
  // In a gust the topmost of them turn over, and back once it is past.
  bool turned = u_wind > 0.0 && u_wet < 0.35 && dice.w < 0.4 && u_wind * gustOver(meters) > 0.25 + dice.w;
  if (turned) one = fract(one + 0.37);
  one += 0.4 * u_wet;
  vec3 ink = fallenInk(dice.z, v_shed.y, v_turned);
  ink *= (0.82 + 0.3 * dice.w + (turned ? 0.15 : 0.0)) * (1.0 - 0.42 * u_wet);
  put(fallenGlyph(one), clear(ink), seen);
}
`);
