/**
 * The river under the streets on a map that leans (drawings/low.ts): its water lies as deep as
 * river/level.ts says, so that it is seen nearer to the middle of the screen than it is. The bank that
 * faces the middle shows its face then, a bridge its side, and under that its posts and dark water.
 *
 * All of the river is drawn flat first, as on a map that doesn't lean, and then each character takes the
 * one that lies where its line of sight meets the water. `seenDownGlsl` finds what it meets, once for
 * every picture of what stands still (`tiltFragment`), and the alpha of what is shown keeps that
 * (shaders/tilt.ts `SHOWN`).
 */
import { classId } from '../../classes';
import { SUB } from '../../glyphs/select';
import { BankKind } from '../../life/river-look';
import { DECK_CODE } from '../../raster/deck-records';
import { raisedOf } from '../../tilt';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { leaningGlsl, Shown, SHOWN, tiltGlsl } from '../tilt';
import { bridgeVertex } from './bridges';
import { placeGlsl } from './streets';

/** What the line of sight into a river meets: these numbers, and from the last three on how far down. */
export const Low = { ground: 0, water: 1, dark: 2, side: 3, post: 8, bank: 14 } as const;
/** In how many steps from the top to the foot of each of them. */
const STEPS = {
  side: Low.post - Low.side,
  post: Low.bank - Low.post,
  bank: SHOWN.turns - Low.bank,
};
/** How far down that is, 0-1 of the way to the water: of what was seen by the middle of its step. */
export function downTo(seen: number): number {
  if (seen < Low.side) return +(seen !== Low.ground);
  // A bridge's side is right under its edge.
  if (seen < Low.post) return (0.4 * (seen - Low.side + 0.5)) / STEPS.side;
  const [from, steps] = seen < Low.bank ? [Low.post, STEPS.post] : [Low.bank, STEPS.bank];
  return (seen - from + 0.5) / steps;
}
export const LOW = {
  /** How thick a bridge is, m: its deck, and the beams under it. */
  thick: raisedOf(1.5),
  /** How many steps a line of sight takes at most. */
  steps: 48,
  /** How much of a bank, and of a post, is wet from the last high water, of all its height. */
  wet: 0.36,
} as const;
/** Only a river's own water and bed are marked so high in the cells: its line past those isn't (shaders/cell.ts). */
export const OWN = 0.85;

/** Needs `tiltGlsl` and `drawingGlsl`. */
export const lowGlsl = /* glsl */ `
uniform float u_low;           // how deep the rivers' water lies, as much as that counts; 0: level with the streets
uniform sampler2D u_over;      // what goes over it, by its kind, and the posts that carry it
// The river's own water, or its bed.
bool lowAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  vec4 is = texelFetch(u_subClass, clamp(ivec2(sub), ivec2(0), textureSize(u_subClass, 0) - 1), 0);
  int cls = int(is.r * 255.0 + 0.5);
  return is.g > ${float(OWN)} && (cls == ${classId('water_area')} || cls == ${classId('water_river')} || cls == ${classId('river_bed')});
}
vec4 overAt(vec2 at) {
  return texelFetch(u_over, clamp(ivec2(floor((at + u_offset) / u_box)), ivec2(0), textureSize(u_over, 0) - 1), 0);
}
// Where that lies which is seen here so deep down.
vec2 downAt(vec2 at, float low) { return at + (at - u_tilt.xy) * u_tilt.z * low; }
// The character of the river that is seen in this one; past the edge of the screen the water goes on as before it.
ivec2 waterOf(vec2 mid) {
  ivec2 slot = ivec2(gl_FragCoord.xy), by = ivec2(floor((downAt(mid, u_low) - mid) / u_box + 0.5));
  for (int i = 0; i < 3; i++) {
    vec2 at = mid + vec2(by) * u_box;
    if (lowAt(at) && overAt(at).r == 0.0) break;
    // Rounded, it may be beside the water that the line of sight has met.
    if (abs(by.x) * int(u_box.x) >= abs(by.y) * int(u_box.y)) by.x -= sign(by.x); else by.y -= sign(by.y);
  }
  ivec2 at = slot + by, most = textureSize(u_over, 0) - 1;
  at = abs(at);
  return most - abs(most - at);
}
`;

/** For `tiltFragment`: which of `Low` is seen from this character of the ground. */
export const seenDownGlsl = /* glsl */ `
int seenDown(vec2 mid) {
  if (u_low <= 0.0 || !lowAt(mid) || overAt(mid).r > 0.0) return ${Low.ground};
  vec2 out_ = mid - u_tilt.xy, far = abs(out_) / u_box;
  // Right behind a nearer bank it is that one's own edge, which hides the water at its foot.
  vec2 ahead = out_ / max(max(far.x, far.y), 0.001), back = mid - 0.66 * ahead;
  if (max(far.x, far.y) * u_tilt.z * u_low > 0.5 && !lowAt(back) && overAt(back).r == 0.0) return ${Low.ground};
  int steps = clamp(int(ceil(2.0 * max(far.x, far.y) * u_tilt.z * u_low)), 1, ${LOW.steps});
  bool under = false;
  for (int i = 1; i <= steps; i++) {
    float down = float(i) / float(steps), low = down * u_low;
    vec2 at = downAt(mid, low);
    vec4 over = overAt(at);
    bool wet = lowAt(at);
    // The cells of a street reach a little beyond its deck.
    for (int k = 1; k < 3 && !wet && over.r == 0.0; k++) over = overAt(at + float(k) * ahead);
    if (over.r > 0.0) {
      if (!under && (low <= ${float(LOW.thick)} || i == 1)) return ${Low.side} + min(int(low / ${float(LOW.thick)} * ${STEPS.side}.0), ${STEPS.side - 1});
      if (over.g > 0.0) return ${Low.post} + min(int(down * ${STEPS.post}.0), ${STEPS.post - 1});
      under = true;
      continue;
    }
    under = false;
    if (!wet) return ${Low.bank} + min(int(down * ${STEPS.bank}.0), ${STEPS.bank - 1});
  }
  return under ? ${Low.dark} : ${Low.water};
}
`;

/** Where a deck lies over the water, by what goes over it, and where its posts stand; a creek's slab is none. */
export const decksVertex = bridgeVertex;
export const decksFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
uniform bool u_posts;
flat in vec4 v_ends;
flat in vec3 v_shape;
flat in vec3 v_runs;
out vec4 o_over;
void main() {
  int code = int(v_shape.z + 0.5);
  if (!u_posts && (code & ${DECK_CODE.slab}) != 0) discard;
  vec2 mid = floor(gl_FragCoord.xy) * u_box - u_offset + 0.5 * u_box, way = v_ends.zw - v_ends.xy;
  float span = max(length(way), 1e-3);
  vec2 dir = way / span, n = vec2(-dir.y, dir.x);
  float x = dot(mid - v_ends.xy, dir), y = abs(dot(mid - v_ends.xy, n));
  // No thinner than one character, or a line of sight would miss it.
  if (x < 0.0 || x >= span || y > max(v_shape.x * u_perMeter, u_posts ? 0.5 * dot(abs(n), u_box) : 0.0)) discard;
  o_over = u_posts ? vec4(0.0, 1.0, 0.0, 0.0) : vec4(float((code & ${DECK_CODE.kinds}) + 1) / 4.0, 0.0, 0.0, 0.0);
}
`;

/** The river as it is seen, over the ground's own: its water where that is, and what stands round it. */
export const lowFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${tiltGlsl}
${leaningGlsl}
${lowGlsl}
uniform sampler2D u_flat;      // the river's characters where they are
uniform sampler2D u_shore;     // the banks (drawings/shore.ts)
uniform bool u_shored;
uniform vec3 u_lit;            // the way the light comes from, x east and y south, and how strong it is
uniform float u_time;
uniform float u_daylight;
float a, b;                    // of this character, 0-1
// The line of an edge that runs across this way, by its characters.
int edge(vec2 across) { int line = stroke(0.0, across); return line == '"' || line == '-' || line == '_' ? '=' : line; }
vec3 side(vec2 mid, float t, float low, out int glyph) {
  vec2 at = downAt(mid, low), e = 1.6 * u_box;
  float kind = overAt(at).r;
  if (kind == 0.0) kind = overAt(downAt(mid, u_low)).r;
  vec2 across = vec2(overAt(at + vec2(e.x, 0.0)).r - overAt(at - vec2(e.x, 0.0)).r, overAt(at + vec2(0.0, e.y)).r - overAt(at - vec2(0.0, e.y)).r);
  across = dot(across, across) > 0.0 ? sign(across) : mid - u_tilt.xy;
  int line = edge(normalize(across / u_box));
  // Its edge catches the light, and the beams under it lie in its own shade.
  glyph = t < 0.3 ? line : t < 0.7 ? '#' : a < 0.5 ? '=' : '#';
  vec3 ink = kind > 0.7 ? vec3(0.5, 0.54, 0.62) : kind > 0.4 ? vec3(0.62, 0.48, 0.34) : vec3(0.86, 0.83, 0.74);
  return ink * (t < 0.3 ? 1.1 : 0.78 - 0.5 * t) * (0.9 + 0.2 * b);
}
vec3 bank(vec2 mid, float t, out int glyph) {
  int cls = classAt(downAt(mid, (t + ${float(0.5 / STEPS.bank)}) * u_low));
  if (cls == ${classId('water_stream')} || cls == ${classId('water_river')}) {
    // A creek falls into it.
    float dice = float(cellHash(site() + ivec2(0, -int(u_time * 6.0))) & 255u) / 255.0;
    glyph = dice < 0.45 ? '|' : dice < 0.7 ? '!' : dice < 0.9 ? ':' : ''';
    return mix(vec3(0.3, 0.58, 0.8), vec3(0.85, 0.95, 1.0), dice);
  }
  int kind = u_shored ? int(texelFetch(u_shore, ivec2(gl_FragCoord.xy), 0).b * 3.0 + 0.5) : ${BankKind.earth};
  float foot = smoothstep(${float(0.88 - LOW.wet)}, ${float(1 - LOW.wet)}, t + 0.1 * (a - 0.5));
  vec3 ink, wet = vec3(0.2, 0.2, 0.13);
  if (kind == ${BankKind.stone}) {
    glyph = a < 0.3 ? 'O' : a < 0.52 ? 'o' : a < 0.68 ? '0' : a < 0.82 ? '8' : a < 0.93 ? '@' : '=';
    ink = mix(vec3(0.5, 0.5, 0.49), vec3(0.86, 0.83, 0.75), b);
    wet = vec3(0.24, 0.31, 0.22);
  } else if (kind == ${BankKind.cut}) {
    // Raw earth, with the roots of what stands over it.
    glyph = a < 0.34 ? '|' : a < 0.52 ? '#' : a < 0.68 ? ':' : a < 0.8 ? '%' : a < 0.9 ? '!' : 'Y';
    ink = mix(vec3(0.5, 0.29, 0.15), vec3(0.8, 0.5, 0.27), b);
  } else if (kind == ${BankKind.grass} && t < 0.5 + 0.25 * b) {
    // It hangs down over the bare earth under it.
    glyph = a < 0.3 ? '"' : a < 0.52 ? 'v' : a < 0.72 ? ';' : a < 0.88 ? '|' : 'w';
    ink = mix(vec3(0.2, 0.5, 0.18), vec3(0.46, 0.7, 0.26), b);
  } else {
    glyph = a < 0.32 ? ':' : a < 0.52 ? '%' : a < 0.7 ? ';' : a < 0.86 ? '#' : '.';
    ink = mix(vec3(0.5, 0.36, 0.22), vec3(0.78, 0.58, 0.37), b);
  }
  // The more it faces the light the brighter; and the lower, the less of the sky it has.
  ink *= (1.0 - 0.4 * t) * (1.0 - 0.36 * u_lit.z * dot(normalize(mid - u_tilt.xy + 0.001), u_lit.xy));
  return mix(ink, wet * (0.7 + 0.5 * b), 0.8 * foot);
}
void main() {
  Seen shown = seenIn(ivec2(gl_FragCoord.xy));
  int what = shown.turn, glyph = ' ';
  if (shown.what != ${Shown.ground} || what == ${Low.ground}) discard;
  vec2 mid = middle();
  if (what == ${Low.water}) {
    o_pick = texelFetch(u_flat, waterOf(mid), 0);
    return;
  }
  look(mid);
  uint hash = cellHash(site() + 8300);
  a = float(hash & 255u) / 255.0;
  b = float(hash >> 8u & 255u) / 255.0;
  if (what == ${Low.dark}) {
    put(a < 0.1 ? '~' : a < 0.3 ? '-' : ' ', a < 0.3 ? vec3(0.07, 0.15, 0.27) * (0.8 + 0.4 * b) : vec3(0.0), seen);
    return;
  }
  vec3 ink;
  if (what < ${Low.post}) {
    float t = float(what - ${Low.side}) / ${STEPS.side}.0;
    ink = side(mid, t, (t + ${float(0.5 / STEPS.side)}) * ${float(LOW.thick)}, glyph);
  } else if (what < ${Low.bank}) {
    float t = float(what - ${Low.post}) / ${STEPS.post}.0;
    glyph = a < 0.6 ? '#' : a < 0.8 ? '|' : 'H';
    ink = mix(vec3(0.78, 0.76, 0.69) * (0.95 - 0.3 * t), vec3(0.44, 0.48, 0.38), 0.8 * step(${float(1 - LOW.wet)}, t)) * (0.85 + 0.3 * b);
  } else ink = bank(mid, float(what - ${Low.bank}) / ${STEPS.bank}.0, glyph);
  // Beside the dark water by day, too, it is in the light.
  put(glyph, max(clear(ink), ink * 0.85 * u_daylight), seen);
}
`);

/** What the lamps, the waves and the rain have made of the flat river since (river/draw.ts), where that is seen. */
export const lowRunFragment = /* glsl */ `${drawingGlsl}
${tiltGlsl}
${leaningGlsl}
${lowGlsl}
uniform sampler2D u_flat;
uniform sampler2D u_run;       // the same characters after that
uniform sampler2D u_ground;
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  Seen shown = seenIn(slot);
  if (shown.what != ${Shown.ground}) discard;
  // A pond or a brook is where it is; what else is no water of a river's has nothing to run on it.
  bool level = shown.turn == ${Low.ground} && !lowAt(middle());
  if (!level && shown.turn != ${Low.water}) discard;
  ivec2 at = level ? slot : waterOf(middle());
  vec4 was = texelFetch(u_flat, at, 0), now = texelFetch(u_run, at, 0);
  if (was == now) discard;
  if (was.a != now.a) { o_pick = now; return; }
  // Only as much brighter or darker: something else may lie over it here, as fog does.
  vec4 here = texelFetch(u_ground, slot, 0);
  o_pick = vec4(here.rgb * min(now.rgb / max(was.rgb, 0.004), vec3(6.0)), here.a);
}
`;
