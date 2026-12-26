/**
 * Ground that was cleared to build on, from straight above (grounds/building-ground/): pale bare earth
 * with the marks of bulldozers, the ruts of the trucks, holes where it is dug, stones, and weeds that
 * come back along its edge. After rain it is dark mud, and water stands in the ruts and the hollows.
 */
import { SHADOW } from '../../glyphs/select';
import { letters } from '../drawings';
import { Ground } from '../drawings/streets';
import { float } from '../float';
import { litGlsl, sheetGlsl } from './sheet';
export { sheetVertex as buildingVertex } from './sheet';

export const CLEARED_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, and its lines. */
  far: 9,
  lines: 2.2,
  /** How far from the middle of its lane a truck leaves its two ruts, m, and how wide a bulldozer goes. */
  ruts: 0.9,
  lane: 1.9,
  passes: 3.6,
  /** How much brighter it is in the sun than by any lamp. */
  sunny: 1.6,
  /** How full it is of characters where a cloud or a house shades it, 0-1 of what it is in the sun. */
  shaded: 0.6,
  /** From how wet it is on water stands on it, 0-1, and how much darker mud is. */
  pools: 0.35,
  mud: 0.46,
} as const;

export const buildingFragment = letters(/* glsl */ `${sheetGlsl}
uniform vec2 u_way;            // which way the bulldozer goes, a meter
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
uniform float u_regrown;       // 1: only patches of it are still bare, with grass between them
uniform float u_wet;           // 0-1: how wet the earth is
// 0-1 over patches so many meters wide.
float patchAt(vec2 on, float size) {
  vec2 at = on / size, cell = floor(at), f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(cell) + 400;
  vec4 v = vec4(cellHash(c) & 255u, cellHash(c + ivec2(1, 0)) & 255u, cellHash(c + ivec2(0, 1)) & 255u, cellHash(c + 1) & 255u) / 255.0;
  return mix(mix(v.x, v.y, f.x), mix(v.z, v.w, f.x), f.y);
}
void main() {
  vec2 mid = middle(), on = groundAt(mid);
  int made = madeAt(mid);
  float d = inside(mid);
  if (d > 0.0 || (made != ${Ground.paving} && made != ${Ground.earth} && made != ${Ground.spot} && made != ${Ground.grass} && made != ${Ground.field})) discard;
  vec4 edge = edges(on);
  uint edgy = cellHash(site() + 577);
  // Grass comes in from all sides, farther here than there.
  edge.r += u_regrown * (6.0 * patchAt(on + 30.0, 5.0) - 2.6);
  if (edge.r < 1.6 * diceOf(edgy, 8)) discard;
${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  bool lines = wide < ${float(CLEARED_LOOK.lines)};
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  float broad = patchAt(on, 11.0), fine = patchAt(on + 70.0, 3.5);
  vec3 pale = vec3(1.0, 0.9, 0.7), raw = vec3(0.94, 0.74, 0.5), damp = vec3(0.68, 0.5, 0.34);
  bool plain = true;
  int glyph;
  vec3 ink;
  float hollow = u_wet > ${float(CLEARED_LOOK.pools)} ? broad * 0.6 + fine * 0.4 : 0.0;
  float deepest = 0.78 - 0.17 * u_wet;
  if (edge.b > 0.0) {
    // A hole, darker the deeper, with a rim of what was dug out.
    bool rim = edge.b < 1.1;
    bool pool = edge.b > 2.0 && u_wet > ${float(CLEARED_LOOK.pools)};
    glyph = pool ? (dice < 0.6 ? '~' : ' ') : rim ? (dice < 0.6 ? '%' : '#') : dice < 0.3 ? ':' : dice < 0.5 ? ';' : dice < 0.56 ? 'o' : ' ';
    ink = pool ? vec3(0.62, 0.55, 0.45) : rim ? raw * 0.85 : damp * (0.95 - 0.06 * min(edge.b, 4.0));
    plain = false;
  } else if (edge.g > 0.0) {
    // Two lanes of ruts. Water stands in them after rain.
    float half_ = ${float(4.4)} - edge.g;
    vec2 way = inward(on, 1);
    float rut_ = abs(abs(half_ - ${float(CLEARED_LOOK.lane)}) - ${float(CLEARED_LOOK.ruts)}) - 0.2;
    int rut = lines ? stroke(rut_ * u_perMeter, way) : -1;
    bool pool = u_wet > ${float(CLEARED_LOOK.pools)} && rut_ < max(0.35, wide * 0.5) && fine > 0.42;
    glyph = pool ? (dice < 0.7 ? '~' : '=') : rut >= 0 && dice < 0.86 ? rut : dice < 0.3 ? ':' : dice < 0.55 ? '.' : ' ';
    ink = pool ? vec3(0.5, 0.6, 0.68) : pale * (rut >= 0 ? 0.68 : 1.0);
    plain = !pool && rut < 0;
    if (pool) ink /= max(0.4, 1.0 - ${float(CLEARED_LOOK.mud)} * u_wet);
  } else if (hollow > deepest) {
    bool shore = hollow < deepest + 0.05;
    glyph = shore ? (dice < 0.5 ? '-' : ' ') : dice < 0.55 ? '~' : dice < 0.75 ? '-' : ' ';
    ink = (shore ? damp : vec3(0.48, 0.58, 0.66)) / max(0.4, 1.0 - ${float(CLEARED_LOOK.mud)} * u_wet);
    plain = false;
  } else {
    // Bare earth in patches, with the passes of a bulldozer over some of it.
    vec2 across = vec2(-u_way.y, u_way.x);
    float v = dot(on, across), u = dot(on, u_way);
    float pass_ = floor(v / ${float(CLEARED_LOOK.passes)});
    bool driven = lines && (edge.a > 0.0 || float(cellHash(ivec2(int(pass_) + 90, int(floor(u / 24.0)) + 90)) & 255u) < 58.0);
    float track = abs(mod(v, ${float(CLEARED_LOOK.passes)}) - ${float(CLEARED_LOOK.passes / 2)}) - 1.15;
    int line = driven ? stroke(track * u_perMeter, across) : -1;
    bool weed = edge.r < 1.5 + 5.0 * broad && edge.a < 0.0 && other < 0.4;
    bool stone = other > 0.985;
    glyph = weed ? (dice < 0.4 ? '"' : dice < 0.7 ? ',' : 'v') : line >= 0 && dice < 0.62 ? line : stone ? 'o' : dice < 0.26 + 0.2 * fine ? '.' : dice < 0.62 ? ':' : dice < 0.68 ? ',' : ' ';
    ink = weed ? vec3(0.5, 0.64, 0.28) : stone ? vec3(0.8, 0.77, 0.7) : mix(raw, pale, clamp(broad * 1.5 - 0.1, 0.0, 1.0)) * (line >= 0 && dice < 0.62 ? 0.8 : 0.96);
    plain = !weed && !stone && line < 0;
  }
  // The bare earth between its lines is fuller in the sun, and the lines stay lines.
  // In the shadow of a cloud it is still fuller than what grows there.
  float day = max(sun, ${float(CLEARED_LOOK.shaded)} * u_sunny);
  if (plain && diceOf(edgy, 16) < 0.8 * day) glyph = glyph == ' ' ? '.' : glyph == ':' && speck < 0.35 ? '+' : glyph == '.' || glyph == ',' ? ':' : glyph;
  // From farther out it has no lines to tell it by, but it is the palest ground there is.
  if (plain && !lines && diceOf(edgy, 24) < 0.75 * day) glyph = glyph == '+' ? '=' : glyph == ':' ? '+' : ':';
  ink *= tone * mix(vec3(1.0), vec3(0.92, 0.84, 0.76) * (1.0 - ${float(CLEARED_LOOK.mud)}), u_wet);
  put(glyph, mix(quiet(ink, 4.6), ink * min(${float(CLEARED_LOOK.sunny)}, 1.0 / max(ink.r, max(ink.g, ink.b))), sun), seen);
}
`);
