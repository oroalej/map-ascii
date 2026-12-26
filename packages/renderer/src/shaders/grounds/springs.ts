/**
 * Hot springs from straight above (grounds/springs/): pools inside a rim of concrete, each as milky as it
 * is warm, with bubbles where the hottest water comes up; the paved ground round them, wet where people
 * climb out; the paths that lead there, and planks over the stream.
 */
import { classId } from '../../classes';
import { SHADOW } from '../../glyphs/select';
import { RINGS, ringGlsl } from '../../life/rings';
import { letters } from '../drawings';
import { Ground } from '../drawings/streets';
import { float } from '../float';
import { litGlsl, sheetGlsl } from './sheet';
export { sheetVertex as springsVertex } from './sheet';

export const SPRINGS_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, its lines, and what lies in the water. */
  far: 4.5,
  lines: 1.3,
  close: 0.75,
  /** How wide the rim of a pool is, m, and how far from it the ground is wet. */
  rim: 0.5,
  wet: 1.3,
  /** The slabs of the paved ground, m. */
  slab: 4,
  /** How far the steps reach into the water, m, and how far apart they are. */
  steps: 1.5,
  tread: 0.5,
  /** How often it bubbles in one place, s, and for how long. */
  bubbles: { period: 2.6, seconds: 0.9 },
  /** How much brighter it is in the sun than by any lamp. */
  sunny: 1.3,
} as const;
const LOOK = SPRINGS_LOOK;

export const springsFragment = letters(/* glsl */ `${sheetGlsl}
uniform float u_time;
uniform vec4 u_pool;           // how warm the pool is, 0-1, how deep, m, its own dice, and 1; all 0 for the ground round them
uniform vec4 u_steps;          // where its steps go in, m, and a meter that way
uniform float u_falling;       // 0-1: how hard it rains
uniform float u_damp;          // 0-1: how wet the ground is
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
${ringGlsl}
// The character of a line that runs that way.
int runs(vec2 way) {
  vec2 cells = abs(way) / u_box;
  if (cells.y < 0.42 * cells.x) return '=';
  if (cells.x < 0.42 * cells.y) return '|';
  return way.x * way.y < 0.0 ? '/' : '\\';
}
void main() {
  vec2 mid = middle(), on = groundAt(mid);
  int made = madeAt(mid);
  float d = inside(mid);
  bool water = made == ${Ground.water};
  // Paths and planks go on through the woods, on their floor.
  if (d > 0.0 || (!water && !(made == ${Ground.none} && classAt(mid) == ${classId('trees')}) && made != ${Ground.earth} && made != ${Ground.spot} && made != ${Ground.grass} && made != ${Ground.field} && made != ${Ground.paving} && made != ${Ground.bed})) discard;
  vec4 edge = edges(on);
  bool pool = u_pool.w > 0.0;
  float deck = max(edge.r, edge.b);
  if (pool ? edge.g < -${float(LOOK.rim)} : edge.g >= -${float(LOOK.rim)} || (edge.a < 0.0 && (deck < 0.0 || water || made == ${Ground.bed}))) discard;
${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  bool lines = wide < ${float(LOOK.lines)}, close = wide < ${float(LOOK.close)};
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  int glyph = ' ';
  vec3 ink = vec3(0.0);
  float shines = 0.0;
  if (pool) {
    float warm = u_pool.x, past = edge.g;
    vec2 in_ = inward(on, 1);
    if (past < max(0.0, 0.3 * wide - 0.1)) {
      // The rim, which the water laps over where it is warm.
      int line = stroke((past + 0.1) * u_perMeter, in_);
      if (line < 0 && !close) discard;
      glyph = line >= 0 ? line : dice < 0.5 ? ':' : '.';
      ink = vec3(1.0, 0.97, 0.88) * (line >= 0 ? 1.0 : 0.6);
    } else {
      // Slow waves from three sides that come and go, and never the same twice across a pool.
      float t = u_time, own = 6.28 * u_pool.z;
      float wave = sin(dot(on, vec2(1.13, 0.52)) + 0.55 * t + own) + sin(dot(on, vec2(-0.71, 1.27)) - 0.43 * t) + sin(dot(on, vec2(0.35, -1.71)) + 0.36 * t + 2.0 * own);
      wave += 0.9 * (speck - 0.5);
      glyph = wave > 1.0 ? '=' : wave > -0.5 ? '~' : wave > -1.6 ? '^' : '-';
      float deep = clamp(past / 2.6, 0.0, 1.0) * clamp(u_pool.y / 1.3, 0.35, 1.0);
      vec3 milky = mix(vec3(0.42, 1.0, 0.84), vec3(0.02, 0.86, 0.78), deep);
      vec3 clear_ = mix(vec3(0.36, 0.82, 1.0), vec3(0.1, 0.5, 1.0), deep);
      ink = mix(clear_, milky, smoothstep(0.0, 0.55, warm));
      // Minerals make the hottest paler.
      ink = mix(ink, vec3(0.7, 1.0, 0.86), 0.25 * smoothstep(0.7, 1.0, warm));
      ink *= 0.84 + 0.12 * wave;
      shines = wave > 1.6 ? 0.35 : 0.0;
      if (lines) {
        vec2 off = on - u_steps.xy;
        float u = dot(off, u_steps.zw), v = abs(dot(off, vec2(-u_steps.w, u_steps.z)));
        if (v < 1.1 && u < ${float(LOOK.steps)} && u > -0.6 && mod(u, ${float(LOOK.tread)}) < max(0.5 * ${float(LOOK.tread)}, 0.6 * wide)) {
          glyph = runs(vec2(-u_steps.w, u_steps.z));
          ink = mix(vec3(0.82, 0.84, 0.76), ink, 0.25 + 0.4 * max(u, 0.0));
        }
      }
      // Where the hot water comes up: a bubble that swells, breaks and leaves a ring.
      uint which;
      vec3 up = lastIn(site(), ivec2(3, 2), ${float(LOOK.bubbles.period)}, ivec4(1, 3, 1, 1), which);
      if (close && warm > 0.75 && past > 1.4 && up.z < ${float(LOOK.bubbles.seconds)} && (which >> 8u & 255u) < 90u) {
        int part = ringPart(up.xy, up.z * 1.7);
        if (part >= 0) { glyph = part; ink = mix(ink, vec3(0.93, 1.0, 0.96), 0.75); }
      }
      if (u_falling > 0.0) {
        vec3 drop = dropAt(site(), u_falling);
        int part = ringPart(drop.xy, drop.z * ${float(RINGS.drop)});
        if (part >= 0) { glyph = part; ink = mix(ink, vec3(0.9, 0.97, 1.0), 0.35); }
      }
      float shadow = clamp(1.0 - past / 0.8, 0.0, 1.0) * max(0.0, dot(in_, normalize(vec2(1.0, 1.0))));
      ink *= 1.0 - 0.4 * shadow;
    }
  } else if (edge.a > 0.0) {
    // Planks from bank to bank, and a rail on either side.
    vec2 across = inward(on, 3);
    int rail = lines ? stroke((edge.a - 0.12) * u_perMeter, across) : -1;
    glyph = rail >= 0 ? rail : runs(across) == '|' ? (speck < 0.5 ? '|' : 'I') : speck < 0.5 ? '=' : '-';
    ink = rail >= 0 ? vec3(0.95, 0.76, 0.52) : mix(vec3(0.6, 0.42, 0.26), vec3(0.78, 0.57, 0.37), other);
  } else if (edge.r > 0.0) {
    // Slabs of concrete, their joints and the edge of it all; darker where feet have wetted it.
    float splashed = clamp(1.0 - (-edge.g - ${float(LOOK.rim)}) / ${float(LOOK.wet)}, 0.0, 1.0);
    // How far from the middle of its slab, which lie in straight rows.
    vec2 slab = mod(on, ${float(LOOK.slab)}) - ${float(LOOK.slab / 2)};
    int rim = stroke((edge.r - 0.15) * u_perMeter, inward(on, 0));
    vec2 half_ = 0.5 * u_box / u_perMeter;
    bvec2 meets = lessThan(${float(LOOK.slab / 2)} - abs(slab), half_);
    int joint = !close ? -1 : meets.x && meets.y ? '+' : meets.x ? '|' : meets.y ? '-' : -1;
    glyph = rim >= 0 ? rim : joint >= 0 ? joint : dice < 0.2 + 0.25 * sun ? ':' : dice < 0.7 ? '.' : ' ';
    ink = mix(vec3(0.78, 0.74, 0.66), vec3(0.72, 0.74, 0.62), other) * (rim >= 0 ? 0.86 : joint >= 0 ? 0.38 : 0.85);
    ink = mix(ink, vec3(0.42, 0.5, 0.52), 0.75 * max(0.8 * splashed * step(0.3, speck), u_damp));
    // Moss in the joints, where it is always damp.
    if (joint >= 0 && other > 0.8) ink = vec3(0.38, 0.56, 0.3);
  } else {
    // Flat stones one after the other, with grass between.
    vec2 way = inward(on, 2);
    int side = lines ? stroke((edge.b - 0.1) * u_perMeter, way) : -1;
    bool stone = dice < 0.7;
    glyph = side >= 0 && speck < 0.6 ? ',' : stone ? (speck < 0.4 ? 'o' : speck < 0.7 ? ':' : '0') : '.';
    ink = (glyph == ',' ? vec3(0.48, 0.6, 0.3) : vec3(0.76, 0.69, 0.57)) * (1.0 - 0.3 * u_damp);
  }
  ink *= mix(1.0, tone, pool ? 0.35 : 1.0);
  // The water gives back what light there is, so that a pool is a pool in a downpour as well.
  vec3 dim = pool ? ink * clamp(0.45 + 1.8 * light, 0.72, 1.0) : quiet(ink, 8.0);
  put(glyph, mix(dim, ink * min(${float(LOOK.sunny)} + shines, 1.0 / max(ink.r, max(ink.g, ink.b))), sun), seen);
}
`);
