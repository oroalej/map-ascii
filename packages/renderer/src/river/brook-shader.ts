/**
 * A creek in characters (river/brooks.ts): glints that drift down a thread of dark water, stones that
 * the dry months leave bare, and where it is steep white water that breaks over rocks. The rocks stay
 * where they are, and the foam runs by.
 */
import { classId } from '../classes';
import { fogHueGlsl } from '../life/fog-hues';
import { muddyGlsl } from '../life/river-look';
import { drawingGlsl, letters } from '../shaders/drawings';
import { Ground, placeGlsl } from '../shaders/drawings/streets';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';

export const BROOK = {
  /** How fast its water goes, m/s: on the flat, less in the dry months, and in rapids. */
  pace: 0.45,
  rushes: 1.8,
  /** From one pool among the rapids to the next, m, about. */
  pools: 24,
  /** How much of a creek is bare stones when it is at its lowest. */
  bare: 0.42,
  /** Rapids of so much are on the slopes, and not down in the plain. */
  slopes: 0.3,
  /** How much wider those get while it pours on the mountain. */
  swells: 0.9,
} as const;

export const brookVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_at;     // tile units; how far down it is, m, and -1 for its left side, 1 for its right
layout(location = 1) in vec4 a_half;   // how far it reaches to its left and right, m; how much of it is rapids; which creek
layout(location = 2) in vec2 a_flow;   // the way it goes, east and south
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;
uniform float u_pours;                 // 0-1: how hard it rains on the mountain
out vec4 v_way;                        // how far down it, how far to the right of its line, and its half widths, m
out vec4 v_flow;                       // the way it goes; how much of it is rapids; which creek
void main() {
  // Rain on the mountain has those of its slopes rise.
  vec2 wide = a_half.xy * (a_half.z < ${float(BROOK.slopes)} ? 1.0 : 1.0 + ${float(BROOK.swells)} * u_pours);
  // Room for its ragged edge, and never less than a character.
  float off = a_at.w * (1.3 * max(wide.x, wide.y) + 1.5 * length(u_box) / u_perMeter);
  v_way = vec4(a_at.z, off, wide);
  v_flow = vec4(a_flow, a_half.zw);
  vec2 at = a_at.xy * u_place.xy + u_place.zw + vec2(-a_flow.y, a_flow.x) * off * u_perMeter;
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const brookFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${muddyGlsl}
${fogHueGlsl}
uniform sampler2D u_picks;     // what it is drawn over, where there is fog
uniform float u_time;
uniform float u_dry;           // 0-1: how low the rivers stand
uniform bool u_woods;          // only what is on a wood's floor
uniform float u_through;       // over the woods, 0-1: how far their crowns part; 0 on the ground
uniform bool u_afar;           // from so far that nothing knows the streets' strips, and that the ground has no creeks of its own
uniform float u_pours;         // 0-1: how hard it rains on the mountain
uniform float u_unit;          // a step along it, m
uniform vec4 u_riverTone;
in vec4 v_way;
in vec4 v_flow;
float die(uint hash, int bit) { return float((hash >> uint(bit)) & 255u) / 255.0; }
// Whether there are woods beside it: a creek that is mapped has a line of its own through them.
bool wooded(vec2 at) {
  vec2 x = vec2(1.5 * u_box.x, 0.0), y = vec2(0.0, 1.5 * u_box.y);
  int trees = ${classId('trees')};
  return classAt(at + x) == trees || classAt(at - x) == trees || classAt(at + y) == trees || classAt(at - y) == trees;
}
// Smooth noise along the creek, 0-1.
float along(float at, int seed) {
  int i = int(floor(at));
  float f = fract(at);
  return mix(die(cellHash(ivec2(i & 4095, seed)), 0), die(cellHash(ivec2((i + 1) & 4095, seed)), 0), f * f * (3.0 - 2.0 * f));
}
// It would be lost in the shade of its trees, and from afar, where it is a thread, in that of its ravine.
vec3 lit(vec3 ink) { return mix(clear(ink), ink, u_woods ? 0.8 : 0.7 * u_through); }
void main() {
  vec2 mid = middle(), way = normalize(v_flow.xy), side = vec2(-way.y, way.x);
  int made = madeAt(mid), cls = classAt(mid);
  bool woods = cls == ${classId('trees')};
  // Its own line is water too, a waterway's; the river or pond that it runs into is an area.
  if ((made == ${Ground.none} && !woods) || made == ${Ground.street} || cls == ${classId('water_area')} || (!u_afar && inside(mid) > 0.0)) discard;
  if (u_woods && (!woods || v_flow.z < ${float(BROOK.slopes)})) discard;
  float s = v_way.x, off = v_way.y;
  // Out in the open it lies on the ground already, under bridges and all.
  if (u_through > 0.0 && !u_afar && !woods && !(cls == ${classId('water_stream')} && wooded(mid))) discard;
  if (u_through > 0.0 && foggy(texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0).rgb)) discard;
  if (u_through > 0.0 && (v_flow.z < ${float(BROOK.slopes)} || die(cellHash(site() + 7100), 0) > u_through)) discard;
  int seed = int(v_flow.w + 0.5);
  // Where it is not so steep there is more calm water between the rocks.
  float steep = v_flow.z, white = steep * smoothstep(0.62 - 0.6 * steep, 0.8 - 0.5 * steep, along(s / ${float(BROOK.pools)}, seed + 40));
  float half_ = (off < 0.0 ? v_way.z : v_way.w) * (1.0 - 0.35 * u_dry * (1.0 - white));
  half_ *= 1.0 + 0.2 * sin(0.9 * s + float(seed)) + 0.12 * sin(2.3 * s);
  // At least a line, one character thick, that never breaks.
  int line = stroke(off * u_perMeter, side);
  if (abs(off) > half_ && line < 0) discard;
  look(mid);
  ivec2 at = site();
  uint own = cellHash(at + 5200);
  float dice = die(own, 0), other = die(own, 8);
  bool rim = abs(off) > 0.62 * half_;
  vec2 mud = mudHere();
  vec3 water = mix(vec3(0.3, 0.68, 0.95), mud.r > 0.0 ? mudInk(vec2(mud.r, 0.0)) : u_riverTone.rgb, mud.r > 0.0 ? 0.9 : 0.6 * u_riverTone.a);
  // The water of the slopes is clear and cold.
  if (mud.r <= 0.0) water = mix(water, vec3(0.34, 0.8, 1.12), (0.4 + 0.5 * u_through) * smoothstep(0.2, 0.6, v_flow.z));
  // Rain up there makes them brown and wild.
  float wild = v_flow.z < ${float(BROOK.slopes)} ? 0.0 : u_pours;
  water = mix(water, mudInk(vec2(0.8, 0.0)), 0.85 * wild);
  white = max(white, 0.7 * wild);
  vec3 froth = mix(vec3(1.0, 1.04, 1.06), vec3(0.95, 0.76, 0.53), wild);
  float night = mix(1.0, 0.55 + 0.35 * u_moonlight, u_lamps);
  if (white > 0.12) {
    // Rocks stand in it, more by its edge, dark on the side that the water comes down.
    if (dice < (rim ? 0.34 : 0.16) * (0.5 + 0.5 * white) * (1.0 - u_through)) {
      put(other < 0.35 ? 'o' : other < 0.65 ? 'O' : other < 0.85 ? '0' : '@', clear(mix(vec3(0.34, 0.36, 0.38), vec3(0.66, 0.65, 0.62), die(own, 16))) * night, seen);
      return;
    }
    // Threads of foam that run between them, each lane at a pace of its own.
    float lane = floor(off / max(0.8, length(side * u_box) / u_perMeter) + 0.5);
    uint row = cellHash(ivec2(int(lane) + 300, seed));
    float x = (s - ${float(BROOK.rushes)} * (0.75 + 0.5 * die(row, 0)) * u_time) / (1.3 * u_unit);
    uint foam = cellHash(ivec2(int(floor(x)) & 4095, int(row & 4095u)));
    float bright = die(foam, 0);
    if (bright < 0.3 + 0.55 * white) {
      float kind = die(foam, 8);
      put(kind < 0.24 ? '*' : kind < 0.42 ? '%' : kind < 0.6 ? '=' : kind < 0.78 ? '~' : kind < 0.9 ? '"' : ':', lit(mix(water, froth, mix(0.7 + 0.3 * white, bright < 0.45 ? 0.9 : 0.3, u_through))) * (1.15 + 0.35 * bright) * night, seen);
      return;
    }
    put(dice < 0.6 ? '~' : '-', lit(mix(water, vec3(0.75, 0.95, 1.0), 0.25 * (1.0 - wild))) * (u_woods ? 1.0 : 0.8 + 0.2 * u_through) * night, seen);
    return;
  }
  // What the water has left bare, more of it by the edge.
  if (dice < ${float(BROOK.bare)} * u_dry * (rim ? 1.5 : 0.8)) {
    put(other < 0.55 ? ':' : other < 0.8 ? '.' : 'o', quiet(mix(vec3(0.66, 0.56, 0.42), vec3(0.75, 0.74, 0.7), other), 3.0), seen);
    return;
  }
  // The trickle: a glint or two that drift down it, over water that lies almost still.
  float drift = (s - ${float(BROOK.pace)} * (1.0 - 0.5 * u_dry) * u_time) / (1.5 * u_unit);
  float glint = die(cellHash(ivec2(int(floor(drift)) & 4095, seed)), 0);
  if (glint < 0.26) put(glint < 0.17 ? '~' : '=', clear(mix(water, vec3(0.85, 1.0, 1.05), 0.55)) * 1.15 * night, seen);
  else put(dice < 0.5 ? '~' : dice < 0.85 ? '-' : '.', clear(water) * (0.85 + 0.3 * other) * night, seen);
}
`);
