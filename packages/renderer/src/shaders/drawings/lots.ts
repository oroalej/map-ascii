/**
 * The empty lots from straight above (drawings/lots.ts), from their records (raster/empty-lots.ts):
 * weeds and tufts of tall grass that lean in the wind, with silvery plumes when they stand high, straw
 * when it is dry, and stubble with heaps of what was cut; the floor and the broken blocks that a house
 * left behind, or old trucks that rust among the weeds; and toward the street a wall of hollow blocks
 * or a fence of wire, with vines on it.
 */
import { FITS } from '../../characters';
import { LOT, lotGlsl, MOST_CUTS } from '../../life/empty-lots';
import { gustGlsl } from '../../life/gusts';
import { patchGlsl } from '../../life/patches';
import { DRIES, strawGlsl } from '../../life/year';
import { LotFront, LotKind } from '../../raster/empty-lots';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { bladesGlsl } from './blades';
import { floodedGlsl, Ground, placeGlsl, UNDER } from './streets';
import { vineGlsl } from './vines';

export const LOT_LOOK = {
  /** Up to how much ground a character covers, m, a lot is more than weeds; and there is any of it. */
  near: FITS.kerbs,
  far: 4,
  /** How far apart tufts stand, m. */
  tuft: 1.9,
  /** From how high a stand on, 0–1, tufts show their plumes. */
  plumes: 0.78,
  /** A truck: half as long and as wide as it is, m, and where its cab starts. */
  truck: [3.3, 1.25, 1.2],
  /** How far apart the posts of a wall or a fence are, m, and how wide the way in is. */
  posts: 2.7,
  gate: 1.5,
} as const;

export const lotVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units: the middles of its front and its back
layout(location = 1) in vec3 a_shape;  // half as wide, m, its kind, and what stands before it
layout(location = 2) in vec3 a_own;    // its dice, how deep it is, m, and nothing
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out vec4 v_ends;                  // canvas px
flat out vec2 v_size;                  // half as wide and as deep, m
flat out ivec3 v_lot;                  // its dice, its kind, its front
void main() {
  v_ends = a_ends * u_place.xyxy + u_place.zwzw;
  v_size = vec2(a_shape.x, a_own.y);
  v_lot = ivec3(vec3(a_own.x, a_shape.yz) + 0.5);
  vec2 dir = normalize(v_ends.zw - v_ends.xy), n = vec2(-dir.y, dir.x);
  float past = length(u_box), wide = v_size.x * u_perMeter + past;
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 to = mix(v_ends.xy - dir * past, v_ends.zw + dir * past, q.x) + n * mix(-wide, wide, q.y);
  gl_Position = vec4((to + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const lotFragment = letters(
  drawingGlsl +
    placeGlsl +
    floodedGlsl +
    /* glsl */ `
flat in vec4 v_ends;
flat in vec2 v_size;
flat in ivec3 v_lot;
uniform int u_day;
uniform vec2 u_cuts[${MOST_CUTS}];         // lots that were cut just now: their dice, and how much of it is done
${strawGlsl}${patchGlsl}${gustGlsl}${bladesGlsl}${vineGlsl}${lotGlsl}
float diceOf(uint hash, int from) { return float(hash >> uint(from) & 255u) / 256.0; }
// The tuft nearest to a place: the way from its heart, m, and its own dice.
vec2 tuftAt(vec2 m, out uint own) {
  vec2 from = m / ${float(LOT_LOOK.tuft)}, least = vec2(9.0);
  own = 0u;
  for (int i = 0; i < 9; i++) {
    ivec2 cell = ivec2(floor(from)) + ivec2(i % 3, i / 3) - 1;
    uint h = cellHash(cell + 7000);
    vec2 off = from - vec2(cell) - 0.2 - 0.6 * vec2(diceOf(h, 0), diceOf(h, 8));
    if (dot(off, off) < dot(least, least)) { least = off; own = h; }
  }
  return least * ${float(LOT_LOOK.tuft)};
}
// Which of the characters of a line runs this way.
int leansTo(vec2 way) {
  vec2 step_ = abs(way) / u_box;
  return step_.x > 2.2 * step_.y ? '-' : step_.y > 2.2 * step_.x ? '|' : way.x * way.y > 0.0 ? '\\' : '/';
}
// An old truck, u along it and v across it, m from its middle; -1 beside it.
int truckPart(vec2 at, vec2 ahead, uint own, float overgrown, uint hash, out vec3 ink) {
  float u = dot(at, ahead), v = dot(at, vec2(-ahead.y, ahead.x)), wide = u_box.x / u_perMeter;
  vec2 size = vec2(${float(LOT_LOOK.truck[0])}, ${float(LOT_LOOK.truck[1])}), off = abs(vec2(u, v)) - size;
  // What grows right beside it lies in its shadow.
  if (max(off.x, off.y) > 0.0) {
    ink = vec3(0.0);
    return max(off.x, off.y) > 0.45 + 0.2 * wide || diceOf(hash, 0) < 0.3 ? -1 : ' ';
  }
  float dice = diceOf(hash, 0), rusty = diceOf(hash, 8);
  vec3 paint = (own & 3u) == 0u ? vec3(0.34, 0.5, 0.72) : (own & 3u) == 1u ? vec3(0.38, 0.58, 0.42) : (own & 3u) == 2u ? vec3(0.78, 0.62, 0.3) : vec3(0.7, 0.36, 0.28);
  vec3 rust = mix(vec3(0.66, 0.32, 0.14), vec3(0.46, 0.25, 0.16), dice);
  ink = 1.25 * clear(rusty < 0.55 ? 1.25 * rust : paint);
  // Weeds come up through the bed, and lean in over its sides.
  if (diceOf(hash, 16) < overgrown * (off.x > -0.9 || off.y > -0.5 ? 0.2 : u < ${float(LOT_LOOK.truck[2])} ? 0.14 : 0.03)) return -1;
  if (wide > 0.95) return u > ${float(LOT_LOOK.truck[2])} ? 'H' : '#';
  vec2 across = vec2(-ahead.y, ahead.x);
  int rim = stroke((abs(v) - size.y + 0.5 * dot(abs(across), u_box) / u_perMeter) * u_perMeter, v > 0.0 ? across : -across);
  int end = stroke((abs(u) - size.x + 0.5 * dot(abs(ahead), u_box) / u_perMeter) * u_perMeter, u > 0.0 ? ahead : -ahead);
  int back = stroke((u - ${float(LOT_LOOK.truck[2])}) * u_perMeter, ahead);
  if (end >= 0 || rim >= 0 || back >= 0) {
    ink *= 1.3;
    return rim >= 0 ? rim : end >= 0 ? end : back;
  }
  if (u > ${float(LOT_LOOK.truck[2])}) {
    // The windshield has gone dark, and the hood is open.
    if (u > 2.0 && u < 2.7) { ink = clear(vec3(0.3, 0.4, 0.5)); return '='; }
    return u > 2.7 ? 'x' : '#';
  }
  ink *= 0.95;
  return dice < 0.3 ? ':' : dice < 0.55 ? '=' : dice < 0.8 ? '-' : '.';
}
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  float d = inside(mid);
  if (d > 0.0 || (made != ${Ground.earth} && made != ${Ground.spot} && made != ${Ground.grass})) discard;
  vec2 way = v_ends.zw - v_ends.xy, dir = normalize(way), n = vec2(-dir.y, dir.x), off = mid - v_ends.xy;
  float x = dot(off, dir) / u_perMeter, y = dot(off, n) / u_perMeter, half_ = v_size.x, deep = v_size.y, wide = u_box.x / u_perMeter;
  // How far in from its nearest side.
  float in_ = min(min(x, deep - x), half_ - abs(y));
  bool near = wide <= ${float(LOT_LOOK.near)};
  vec2 meters = metersAt(mid), m = mod(meters, 8192.0);
  look(mid);
  if (floodOn(mid, made, d) > ${float(UNDER.shore)}) discard;
  uint hash = cellHash(site() + 6100);
  float dice = diceOf(hash, 0), tone = 0.78 + 0.44 * diceOf(hash, 8);

  // How long ago it was cut, and whether a man is at it now.
  int since = sinceCut(v_lot.x, u_day);
  bool fresh = since < ${LOT.lies};
  float done = -1.0;
  for (int i = 0; i < ${MOST_CUTS}; i++) if (int(u_cuts[i].x) == v_lot.x) done = u_cuts[i].y;
  float own = 0.5 * skyNoise(meters, 1638, 61u) + 0.5 * skyNoise(meters, 3641, 62u);
  float high = lotHeight(since, u_vines) * (0.55 + 0.9 * own);
  bool cut = done >= 0.0 && mown(x, y, deep, half_, done);
  if (cut) {
    fresh = true;
    high = 0.04;
  }
  int glyph;
  vec3 ink;

  // What closes it off to the street.
  if (v_lot.z != ${LotFront.open} && near) {
    vec2 side = abs(y) > half_ - min(x, 1.5) ? (y > 0.0 ? n : -n) : -dir;
    bool front = side == -dir;
    float out_ = front ? -x : abs(y) - half_, along = front ? y : x;
    int line = in_ < 1.6 && x < deep && in_ > -1.6 ? stroke(out_ * u_perMeter, side) : -1;
    float gate = (float(v_lot.x & 63) / 64.0 - 0.5) * half_;
    if (line >= 0 && !(front && abs(y - gate) < ${float(LOT_LOOK.gate)}) && (front || x < 0.6 * deep)) {
      float next = max(dot(abs(vec2(-side.y, side.x)), u_box) / u_perMeter, 0.1);
      bool post = fract(along / ${float(LOT_LOOK.posts)}) * ${float(LOT_LOOK.posts)} < next, wall = v_lot.z == ${LotFront.wall};
      int vine = vineAt(meters, wall ? 1.0 : 0.7);
      if (vine > 0 && (vine == 2 || dice < 0.5)) {
        glyph = vinePart(vine, hash, ink);
        put(glyph, clear(ink), seen);
        return;
      }
      // Blocks have come off its top here and there.
      if (wall && diceOf(hash, 16) < 0.1) line = ':';
      ink = wall ? mix(vec3(0.7, 0.69, 0.65), vec3(0.52, 0.5, 0.47), dice) : vec3(0.6, 0.48, 0.36);
      put(post ? (wall ? '#' : '+') : line, clear(ink) * (post ? 1.15 : wall ? 0.95 : 0.7), seen);
      return;
    }
  }
  // Its rim is ragged, and what grows there runs on into what is beside it.
  if (in_ < 0.9 * own * (near ? 1.0 : 0.6)) discard;

  if (v_lot.y == ${LotKind.trucks}) {
    int many = half_ > 5.6 && deep > 13.0 ? 2 : 1;
    for (int i = 0; i < many; i++) {
      uint die = cellHash(ivec2(v_lot.x & 4095, 90 + i + (v_lot.x >> 12)));
      vec2 at = vec2(x - deep * (many == 1 ? 0.5 : i == 0 ? 0.34 : 0.68), y - (many == 1 ? 0.0 : i == 0 ? -0.42 : 0.4) * half_);
      float turn = (diceOf(die, 0) - 0.5) * 0.9 + (diceOf(die, 8) < 0.5 ? 3.14159 : 0.0) + ((die & 0x10000u) == 0u ? 0.0 : 1.5708);
      vec2 ahead = cos(turn) * dir + sin(turn) * n;
      glyph = truckPart(at.x * dir + at.y * n, ahead, die >> 20u, high, hash, ink);
      if (glyph < 0) continue;
      put(glyph, ink, seen);
      return;
    }
  }
  if (v_lot.y == ${LotKind.rubble} && dice > 0.72 * high) {
    // The floor of a house that is gone, with what is left of its walls.
    vec2 heart = vec2(x - 0.52 * deep, y), room = vec2(0.3 * deep, 0.66 * half_);
    vec2 rim = abs(heart) - room;
    bool in_x = rim.x > rim.y;
    vec2 to = in_x ? (heart.x > 0.0 ? dir : -dir) : (heart.y > 0.0 ? n : -n);
    int line = near && max(rim.x, rim.y) < 1.5 ? stroke(max(rim.x, rim.y) * u_perMeter, to) : -1;
    float heap = skyNoise(meters, 2731, 63u);
    if (line >= 0 && own < 0.56 && min(rim.x, rim.y) < 0.0) {
      put(diceOf(hash, 16) < 0.35 ? '#' : line, 1.35 * clear(mix(vec3(0.72, 0.68, 0.62), vec3(0.62, 0.4, 0.3), diceOf(hash, 8) * 0.8)), seen);
      return;
    }
    if (heap > 0.56 && in_ > 1.2) {
      float pick = diceOf(hash, 16);
      glyph = pick < 0.2 ? '#' : pick < 0.38 ? '%' : pick < 0.5 ? '=' : pick < 0.58 ? '[' : pick < 0.66 ? ']' : pick < 0.8 ? 'o' : pick < 0.88 ? '/' : ':';
      ink = pick < 0.8 && pick >= 0.66 ? vec3(0.66, 0.42, 0.32) : pick < 0.88 && pick >= 0.8 ? vec3(0.62, 0.34, 0.2) : vec3(0.7, 0.68, 0.64) * (0.7 + 0.4 * diceOf(hash, 8));
      put(glyph, 1.35 * clear(ink), seen);
      return;
    }
    if (max(rim.x, rim.y) < 0.0) {
      put(dice < 0.86 ? '.' : ':', quiet(vec3(0.6, 0.57, 0.52), 4.5) * tone, seen);
      return;
    }
  }

  vec2 press = pressAt(mid, meters);
  float push = length(press), dry = strawOn(meters, ${float(DRIES.weeds)});
  uint tufts;
  vec2 from = near ? tuftAt(m, tufts) : vec2(0.0);
  float far = length(from), tall = high * (near ? 0.7 + 0.6 * diceOf(tufts, 16) : 1.0);
  if (fresh && !cut) tall = min(tall, 0.12);
  if (tall < 0.16) {
    // Stubble, and heaps of what was cut.
    float heap = skyNoise(meters, 2048, 64u);
    bool lies = fresh && heap > 0.58;
    glyph = lies ? (dice < 0.4 ? '%' : dice < 0.7 ? '&' : ';') : dice < 0.34 ? '.' : dice < 0.55 ? ''' : dice < 0.66 ? ',' : ' ';
    ink = lies ? mix(vec3(0.52, 0.66, 0.24), vec3(0.72, 0.66, 0.32), min(1.0, float(cut ? 0 : since) / 4.0)) : vec3(0.5, 0.52, 0.24);
    put(glyph, quiet(ink, lies ? 7.0 : 5.5) * tone, seen);
    return;
  }
  bool rank = near && tall > 0.42;
  if (rank && far < 0.62 * max(1.0, wide / 0.6)) {
    // The heart of a tuft, with its plumes once it is high enough.
    bool plume = tall > ${float(LOT_LOOK.plumes)} && (tufts & 0x3000000u) > 0x1000000u;
    glyph = plume ? (dice < 0.6 ? '*' : 'Y') : dice < 0.4 ? 'W' : dice < 0.7 ? '%' : 'Y';
    ink = plume ? mix(vec3(0.94, 0.86, 0.62), vec3(0.96, 0.78, 0.66), diceOf(tufts, 8)) : vec3(0.42, 0.78, 0.26);
  } else if (rank) {
    // Its blades hang out all round it.
    glyph = dice < 0.62 ? leansTo(from) : dice < 0.8 ? 'v' : '"';
    ink = mix(vec3(0.2, 0.52, 0.16), vec3(0.4, 0.74, 0.24), clamp(1.4 - far / ${float(LOT_LOOK.tuft)}, 0.0, 1.0) * diceOf(hash, 16));
  } else {
    float lush = dice * (1.3 - 0.6 * tall);
    glyph = lush < 0.2 ? '"' : lush < 0.34 ? 'v' : lush < 0.5 ? ',' : lush < 0.64 ? ';' : lush < 0.78 ? ''' : lush < 0.9 ? '.' : ' ';
    ink = mix(vec3(0.26, 0.44, 0.14), vec3(0.26, 0.62, 0.2), tall);
  }
  if (dry > 0.5) glyph = withered(glyph, diceOf(hash, 24));
  ink = strawed(quiet(ink, 5.0 + 3.0 * tall) * tone, dry);
  if (glyph != ' ' && push > 0.05) {
    glyph = bent(glyph, press, 1.4 * diceOf(hash, 16) * push / max(1.0, u_wind) * (0.8 + 0.6 * tall));
    ink *= 1.0 + 0.55 * min(push, 1.0);
  }
  put(glyph, ink, seen);
}
`,
);
