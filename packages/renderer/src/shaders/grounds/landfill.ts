/**
 * A landfill from straight above (grounds/landfill/): bare earth that trucks drive over, a pit where
 * more of it is dug, the heap under its cover of soil with a step every few meters, and the open face,
 * where all the city's garbage lies in every color it has.
 */
import { SHADOW } from '../../glyphs/select';
import { letters } from '../drawings';
import { float } from '../float';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as landfillVertex } from './sheet';

export const LANDFILL_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, and its lines. */
  far: 9,
  lines: 2.2,
  /** Where the heap has its steps, m from its edge. */
  steps: [0.6, 5.5, 10.5],
  /** How far from the middle of a track its two ruts are, m, and how wide the tracks of a bulldozer lie apart. */
  ruts: 0.95,
  passes: 3.4,
  /** How much brighter it is in the sun than by any lamp. */
  sunny: 1.4,
  /** Over how many m bare ground without a fence gives way to what lies beside it, and how dim it is without sun. */
  fades: 7,
  dims: 0.55,
} as const;
const [FIRST, SECOND, THIRD] = LANDFILL_LOOK.steps.map(float);
/** Plastic, cartons, cloth and tins. */
const BITS = ['0.93, 0.93, 0.9', '0.42, 0.62, 0.92', '0.9, 0.36, 0.3', '0.95, 0.8, 0.34', '0.36, 0.72, 0.46', '0.72, 0.5, 0.86', '0.72, 0.6, 0.44', '0.55, 0.52, 0.5']; // prettier-ignore

export const landfillFragment = letters(/* glsl */ `${sheetGlsl}
uniform vec4 u_face;           // where the face begins on the ground, m, and a meter along it
uniform vec2 u_open;           // how long the face is and how far behind it garbage lies open, m; -1 for a yard without a fence, -2 for one of pale gravel
uniform vec4 u_push;           // where earth is pushed in the pit from, and a meter that way
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
uniform float u_wet;           // 0-1: how wet the earth is
const vec3 bits[${BITS.length}] = vec3[](${BITS.map((bit) => `vec3(${bit})`).join(', ')});
void main() {
${startGlsl}  uint edgy = cellHash(site() + 577);
  // One with no fence round it goes over into what lies beside it.
  bool unfenced = u_open.x < 0.0, gravel = u_open.x < -1.5;
  if (edge.r < (unfenced ? ${float(LANDFILL_LOOK.fades)} : 1.8) * diceOf(edgy, 8)) discard;
${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  bool lines = wide < ${float(LANDFILL_LOOK.lines)};
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  // The bare earth between its lines is fuller in the sun, and the lines stay lines.
  bool plain = false, full = diceOf(edgy, 16) < 0.75 * sun;
  vec3 bit = bits[int(hash >> 5u & 7u)];
  // Behind the face, from its line on, and how far from the edge of what is open there.
  vec2 off = on - u_face.xy, into = vec2(-u_face.w, u_face.z);
  float along = dot(off, u_face.zw), deep = dot(off, into);
  float open = min(min(along + 2.0, u_open.x + 2.0 - along), min(deep, u_open.y - deep));
  // Its edge is ragged, but not where the trucks back up to it.
  float ragged = open + (deep < 3.0 ? 0.0 : 3.5 * (float(cellHash(ivec2(floor(on / 3.0)) + 64) & 255u) / 255.0 - 0.5));
  int glyph;
  vec3 ink;
  if (ragged > 0.0) {
    // What came last lies by the face; farther in it is rolled flat, and soil comes over it.
    float fresh = clamp(1.0 - deep / u_open.y, 0.0, 1.0);
    bool covered = other > 0.6 + 0.4 * fresh;
    glyph = covered ? (dice < 0.5 ? ':' : ';') : dice < 0.17 ? '%' : dice < 0.34 ? '&' : dice < 0.48 ? '#' : dice < 0.6 ? '*' : dice < 0.72 ? '$' : dice < 0.86 ? '~' : '=';
    ink = covered ? vec3(0.74, 0.62, 0.53) : mix(vec3(0.62, 0.58, 0.54), bit, 0.35 + 0.55 * speck) * (0.62 + 0.4 * fresh);
  } else if (edge.g > 0.0 && edge.a < 0.0) {
    // Soil over what is full, up the heap step by step: the sides that face the light are the bright ones.
    vec2 up = inward(on, 1);
    float light = 0.92 + mix(0.26, 0.42, sun) * dot(up, normalize(vec2(1.0, 1.0)));
    float step_ = edge.g < ${SECOND} ? ${FIRST} : edge.g < ${THIRD} ? ${SECOND} : ${THIRD};
    float past = edge.g - step_;
    int line = lines ? stroke((past - 0.5 * wide) * u_perMeter, up) : -1;
    bool scrap = other < 0.05;
    glyph = line >= 0 ? line : scrap ? (dice < 0.5 ? '*' : '~') : dice < 0.4 ? ':' : dice < 0.62 ? ';' : dice < 0.8 ? '.' : ' ';
    ink = vec3(0.92, 0.74, 0.58) * (line >= 0 ? 1.12 : past < 2.2 ? light * 0.72 : 0.84);
    if (scrap && line < 0) ink = bit * 0.85;
    plain = line < 0 && !scrap;
  } else if (edge.a > 0.0) {
    // Where the trucks drive, two ruts each way, with water in them after rain.
    float half_ = edge.a;
    vec2 way = inward(on, 3);
    int rut = lines ? stroke((abs(half_ - 1.6) - 0.35) * u_perMeter, way) : -1;
    bool pool = u_wet > 0.35 && speck < 0.3 && half_ > 0.8 && half_ < 2.4;
    glyph = pool ? '~' : rut >= 0 && dice < 0.75 ? rut : dice < 0.45 ? ':' : dice < 0.6 ? '.' : ' ';
    ink = pool ? vec3(0.55, 0.68, 0.82) : vec3(0.96, 0.82, 0.7) * (rut >= 0 ? 0.78 : 0.95);
    plain = !pool && rut < 0;
  } else if (edge.b > 0.0) {
    // The pit, with the marks of tracks all across it.
    vec2 there = on - u_push.xy;
    vec2 across = vec2(-u_push.w, u_push.z);
    float v = dot(there, across), u = dot(there, u_push.zw);
    float lane = floor(v / ${float(LANDFILL_LOOK.passes)});
    bool driven = lines && float(cellHash(ivec2(int(lane) + 90, int(floor(u / 26.0)) + 90)) & 255u) < 150.0;
    int line = driven ? stroke((abs(mod(v, ${float(LANDFILL_LOOK.passes)}) - 1.7) - ${float(LANDFILL_LOOK.ruts)}) * u_perMeter, across) : -1;
    bool rim = edge.b < 1.6;
    glyph = line >= 0 && dice < 0.8 ? line : rim && dice < 0.7 ? '%' : dice < 0.34 ? ':' : dice < 0.55 ? '.' : dice < 0.64 ? ',' : dice < 0.67 ? 'o' : ' ';
    ink = mix(vec3(0.84, 0.56, 0.42), vec3(0.94, 0.74, 0.62), speck) * (rim ? 0.66 : line >= 0 ? 0.72 : 0.92);
    plain = line < 0;
  } else {
    bool weed = edge.r < 5.0 && other < 0.22;
    // Nobody throws anything away in a yard of machines or of trucks.
    bool scrap = u_open.x > 0.0 && other > 0.975;
    glyph = weed ? (dice < 0.5 ? '"' : ',') : scrap ? '*' : dice < 0.36 ? '.' : dice < 0.58 ? ':' : dice < 0.64 ? ',' : ' ';
    ink = weed ? vec3(0.5, 0.62, 0.28) : scrap ? bit * 0.8 : vec3(0.88, 0.7, 0.54) * 0.86;
    plain = !weed && !scrap;
    if (gravel && !weed) glyph = dice < 0.3 ? ':' : dice < 0.5 ? 'o' : dice < 0.62 ? '%' : dice < 0.8 ? '.' : ' ';
  }
  if (plain && full) glyph = glyph == ' ' ? '.' : glyph == ':' && speck < 0.4 ? '+' : glyph == '.' || glyph == ',' ? ':' : glyph;
  if (gravel) ink = mix(ink, vec3(0.92, 0.89, 0.82) * (plain ? 0.8 + 0.2 * speck : 0.75), 0.8);
  ink *= tone * (1.0 - 0.34 * u_wet);
  put(glyph, mix(quiet(unfenced && !gravel ? ink * ${float(LANDFILL_LOOK.dims)} : ink, 8.0), ink * min(${float(LANDFILL_LOOK.sunny)}, 1.0 / max(ink.r, max(ink.g, ink.b))), sun), seen);
}
`);
