/**
 * Leaves in a streetlight, as they lie on the ground by night (drawings/leaf-shadows.ts): a quad a
 * lamp and tree over the picks. Each character looks back along its ray to the lamp for the leaves
 * it passes through up in the crown.
 *
 * Taken from written accounts of leaf shade: small gaps throw round spots of light, shadows grow and
 * fray the farther they fall from a near lamp, and bare trees throw branching ones wider than the tree.
 */
import { MAX_CLASSES } from '../../classes';
import { SUB } from '../../glyphs/select';
import { GUST, gustGlsl } from '../../life/gusts';
import { LampState } from '../../life/lights';
import { skyNoiseGlsl } from '../../life/sky';
import { cutGlsl } from '../../power/mark';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { lampSwitchGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { SHADED } from './clouds';

/** How many trees the visitor shakes at once are looked for. */
export const SHAKEN = 3;

const LEAF = {
  /** How far apart the leaves are up in the crown, m, and on the ground at least, characters. */
  apart: 0.85,
  least: 6.4,
  /** Half as long and as wide as they are, of that. */
  long: 0.66,
  wide: 0.46,
  /** The share of places with a leaf, in the middle of a crown and at its rim. */
  share: [0.96, 0.55],
} as const;
/**
 * The light: how much larger a leaf is thrown for each m from the lamp's foot; and that it goes so
 * much farther than the shadow, m, and is dimmer from this share of the way on.
 */
const LIT = { grows: 0.012, past: 4, dims: 0.55 } as const;
/** How many fronds a palm's shadow has, and how many limbs a tree's without leaves. */
const LIMBS = { fronds: 9, boughs: 6 } as const;
/** How far a crown leans, m under a press of 1 (life/gusts.ts `pressAt`), and at most, of its radius. */
const LEAN = { far: 1.9, most: 0.42 } as const;
/** The light between the leaves, and the leaves' shadows. */
const LIGHT = [1, 0.8, 0.46] as const;
const INK = [0.13, 0.15, 0.24] as const;

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Where a crown's leaves are thrown: m from the lamp's foot, up in the crown and on the ground. */
const throwGlsl = /* glsl */ `
const float GROWS = ${LIT.grows};
vec2 thrown(vec2 crown, float times) { return crown * times / max(1.0 - length(crown) * times * GROWS, 0.35); }
`;

export const leafShadowVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_lamp;   // where its head is, its byte (life/lights.ts), how far it throws the shadow, m
layout(location = 1) in vec4 a_tree;   // its trunk; its radius, m; its seed
layout(location = 2) in vec4 a_kind;   // whether it is a palm, how many of its leaves it has, and how far from its trunk these boughs are, m
uniform vec4 u_place;                  // those places to canvas px
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_perMeter;
uniform float u_time;
uniform float u_daylight;
uniform bool u_shimmer;
uniform float u_near;
uniform sampler2D u_light;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec4 u_shaken[${SHAKEN}];             // where the visitor shakes a tree, and how far it swings, and late, m
flat out vec4 v_at;                    // the lamp's foot and the trunk, canvas px
flat out vec4 v_crown;                 // its radius, m; how much larger it is thrown; palm; leaves
flat out ivec2 v_seed;                 // the tree's, and the lamp's byte
flat out float v_on;                   // how much the lamp shines, and how far, m
flat out float v_reach;
flat out vec4 v_air;                   // how the air presses on the tree, and did a moment ago
flat out vec4 v_ends;                  // and on its upwind and its downwind rim
flat out vec2 v_swing;
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
${lampSwitchGlsl}
${throwGlsl}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vec2 lamp = a_lamp.xy * u_place.xy + u_place.zw, trunk = a_tree.xy * u_place.xy + u_place.zw;
  int byte_ = int(a_lamp.z);
  // As its pool has it, so that both blink as one: it may have no power, or have been switched.
  ivec2 cell = ivec2(floor((lamp + u_shift) / u_cell));
  if (cell == clamp(cell, ivec2(0), textureSize(u_light, 0) - 1)) {
    vec4 pool = texelFetch(u_light, cell, 0);
    if (pool.r < 0.3 || ${cutGlsl('pool.b')}) return;
    int now = int(pool.g * 255.0 + 0.5), state = now & 7;
    if (state == ${LampState.working} || state == ${LampState.flicker}) byte_ = now;
  }
  v_on = u_near * lamps() * switchedOn(byte_);
  // Half as deep as its pool's stutter, as so much ground should not flash.
  if (u_shimmer && (byte_ & 7) == ${LampState.flicker}) v_on *= 0.5 + 0.5 * lampStutter(byte_ >> 3);
  if (v_on < 0.02) return;
  vec2 stem = (trunk - lamp) / u_perMeter;
  float radius = a_tree.z, far = length(stem), times = a_lamp.w / ((far + radius) * (1.0 + a_lamp.w * GROWS));
  v_reach = a_lamp.w + ${float(LIT.past)};
  v_at = vec4(lamp, trunk);
  v_crown = vec4(radius, times, a_kind.xy);
  v_seed = ivec2(int(a_tree.w), byte_);
  vec2 ground = u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep, rim = u_windDir * radius;
  v_air = vec4(pressAt(trunk, ground), u_wind * gustOver(ground + u_windDir * u_wind * ${float(GUST.speed * 0.8)}) * u_windDir);
  v_ends = vec4(pressAt(trunk - rim * u_perMeter, ground - rim), pressAt(trunk + rim * u_perMeter, ground + rim));
  v_swing = vec2(0.0);
  for (int i = 0; i < ${SHAKEN}; i++)
    if (distance(u_shaken[i].xy, trunk + a_kind.zw * u_perMeter) < u_perMeter) v_swing += u_shaken[i].zw;
  // All that is within the light and within what the crown shades, with room to lean.
  float wide = 1.6 * radius, reach = v_reach * u_perMeter;
  vec2 way = far > 0.0 ? stem / far : vec2(0.0);
  float first = far - wide, last = length(thrown(way * (far + wide), times));
  first = first > 0.0 ? length(thrown(way * first, times)) : -length(thrown(way * first, times));
  float across = wide * last / (far + wide);
  vec2 heart = lamp + way * 0.5 * (first + last) * u_perMeter;
  vec2 size = vec2(max(0.5 * (last - first), across) * u_perMeter);
  vec2 low = max(heart - size, lamp - reach), high = min(heart + size, lamp + reach);
  if (any(greaterThan(low, high))) return;
  vec2 at = mix(floor((low + u_offset) / u_box), ceil((high + u_offset) / u_box), vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const leafShadowFragment = letters(/* glsl */ `${drawingGlsl}
flat in vec4 v_at;
flat in vec4 v_crown;
flat in ivec2 v_seed;
flat in float v_on;
flat in float v_reach;
flat in vec4 v_air;
flat in vec4 v_ends;
flat in vec2 v_swing;
uniform bool u_leaves;                 // the leaves' shadows, or first the light between them
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
uniform sampler2D u_picks;             // the ground's characters
uniform sampler2D u_subAttr;
uniform bool u_floor[${MAX_CLASSES}];      // the classes that are ground, or 1: a roof where it has a height
uniform int u_over[${MAX_CLASSES}];
${cellHashGlsl}
${throwGlsl}
vec4 diceOf(uint h) { return vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0; }
// The stroke that runs the way of a.
int blade(vec2 a) {
  vec2 cell = abs(a) / u_box;
  return cell.x > 1.7 * cell.y ? '-' : cell.y > 1.7 * cell.x ? '|' : a.x * a.y > 0.0 ? '\\' : '/';
}
// How far the wind and the visitor bend the crown there, m: the rim more than the middle, a gust
// where it has come to, and each bough in its own time.
vec2 leanAt(vec2 q) {
  vec2 d = q / v_crown.x;
  float along = clamp(dot(d, u_windDir), -1.0, 1.0), r = min(dot(d, d), 1.2);
  float bough = 0.5 + 0.5 * sin(dot(d, vec2(4.1, 5.3)) + float(v_seed.x & 63));
  vec2 lean = ${float(LEAN.far)} * (mix(v_air.xy, along < 0.0 ? v_ends.xy : v_ends.zw, abs(along)) - 0.6 * bough * v_air.zw);
  lean += vec2(mix(v_swing.x, v_swing.y, bough), 0.35 * mix(v_swing.y, v_swing.x, bough) * sin(dot(d, vec2(5.0, -3.0))));
  return (0.35 + 0.65 * r) * lean * min(1.0, ${float(LEAN.most)} * v_crown.x / max(length(lean), 0.001));
}
// How much of the light comes so far from the lamp's foot, m.
float lightAt(float far) { return v_on * (1.0 - smoothstep(${float(LIT.dims)} * v_reach, v_reach, far)); }
bool roofed(vec2 at) {
  ivec2 sub = ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  return u_over[classAt(at)] == 1 && texelFetch(u_subAttr, clamp(sub, ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r > 0.0;
}
void main() {
  vec2 at = middle();
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec4 seen = sceneAt(at, 1.0), was = texelFetch(u_picks, slot, 0);
  int kept = int(was.a * 255.0 + 0.5) & 127;
  if (sparked(seen) || !u_floor[classAt(at)] || roofed(at)) discard;
  // The walls that are seen south east of a roof (roofs.ts), and their windows.
  if ((kept == '#' || kept == '"') && (roofed(at - u_box) || roofed(at - 2.0 * u_box) || roofed(at - 3.0 * u_box))) discard;

  // Back along the ray, into the crown as it would stand without the wind.
  vec2 g = (at - v_at.xy) / u_perMeter, stem = (v_at.zw - v_at.xy) / u_perMeter;
  float far = length(g), radius = v_crown.x;
  if (far > v_reach) discard;
  vec2 q = g / (v_crown.y * (1.0 + far * GROWS)) - stem, still = q;
  for (int i = 0; i < 3; i++) q = still - leanAt(q);
  if (length(q) > 1.35 * radius) discard;

  float apart = max(${float(LEAF.apart)}, ${float(LEAF.least)} * u_box.x / (u_perMeter * v_crown.y));
  ivec2 mid = ivec2(floor(q / apart)), own = ivec2(v_seed.x & 4095, v_seed.x >> 12);
  float gust = min(length(v_air.xy) + 0.4 * max(u_wind - 0.6, 0.0), 1.5), nearest = 1.0, gap = 9.0, lit;
  int glyph = -1;
  float dark = 0.0;
  for (int i = 0; i < 9; i++) {
    ivec2 id = mid + ivec2(i % 3, i / 3) - 1;
    uint h = cellHash(id + own);
    vec4 dice = diceOf(h), more = diceOf(cellHash(ivec2(int(h >> 8u), 7)));
    vec2 leaf = (vec2(id) + 0.5 + 0.55 * (dice.zw - 0.5)) * apart;
    float turn = atan(leaf.y, leaf.x) + 0.1 * float(v_seed.x & 63);
    float r = length(leaf) / (radius * (1.0 + 0.1 * sin(3.0 * turn) + 0.07 * sin(5.0 * turn + 1.0)));
    if (r > 1.0) continue;
    // Where it lies on the ground in a calm: how much light there is to shade.
    vec2 lies = thrown(stem + leaf, v_crown.y);
    float fall = v_on * (1.0 - smoothstep(0.85, 1.0, length(lies) / v_reach));
    // It stirs a little always, and tosses in a gust, each to its own beat.
    vec2 stir = 0.09 * (0.6 + u_wind) * vec2(sin(u_time * (0.7 + 0.5 * more.x) + 6.3 * more.y), cos(u_time * (0.6 + 0.5 * more.y) + 6.3 * more.x));
    stir += 0.24 * gust * vec2(sin(u_time * (4.0 + 2.0 * more.z) + 6.3 * more.w), cos(u_time * (3.6 + 2.0 * more.w) + 6.3 * more.z));
    vec2 now = thrown(stem + leaf + leanAt(leaf) + stir * apart, v_crown.y);
    // By whole characters, so that it keeps its shape on its way.
    vec2 off = vec2(slot - ivec2(floor((v_at.xy + now * u_perMeter + u_offset) / u_box))) * u_box;
    float size = apart * v_crown.y * (1.0 + length(now) * GROWS) * u_perMeter * (0.8 + 0.4 * more.z);
    if (dice.x < fall * v_crown.w * (1.0 - v_crown.z) * mix(${LEAF.share.map(float).join()}, smoothstep(0.6, 1.0, r))) {
      // Leaves of a spray lie much the same way: outward from the lamp, more or less.
      float bend = 2.0 * (diceOf(cellHash((id >> 1) + own + 99)).x - 0.5) + 0.5 * (dice.y - 0.5);
      vec2 a = normalize(now + 0.001);
      a = vec2(a.x * cos(bend) - a.y * sin(bend), a.x * sin(bend) + a.y * cos(bend));
      vec2 n = vec2(-a.y, a.x);
      // Now and then it turns its edge to the light.
      float open_ = 0.8 + 0.2 * sin(u_time * (0.5 + 0.4 * more.w) + 6.3 * more.x) - 0.25 * gust * (0.5 + 0.5 * sin(u_time * (3.0 + more.x) + 6.3 * more.y));
      float u = dot(off, a) / (${float(LEAF.long)} * size), thick = 0.52 * max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
      float broad = ${float(LEAF.wide)} * size * open_ * (1.0 - u * u), w = dot(off, n) / max(broad, thick);
      float e = max(abs(u), abs(w));
      if (e >= nearest) continue;
      nearest = e;
      // All of one leaf is alike, so that it stands out from the next.
      dark = 0.72 + 0.4 * more.y;
      glyph = broad < 0.8 * thick ? blade(a) : abs(w) > 0.72 ? (off.y > 0.0 ? ''' : ',') : more.x < 0.6 ? '%' : '&';
    } else gap = min(gap, length(off) / size);
  }
  // A palm has fronds instead, which curl over one way and narrow to their tips; and one that has
  // dropped its leaves, bare limbs that fork.
  bool palm = v_crown.z > 0.5, bare = !palm && v_crown.w < 0.6;
  float r = length(q) / radius;
  if (glyph < 0 && r > 0.1 && r < 1.0 && (palm || bare) && diceOf(cellHash(site())).x < 2.0 * lightAt(far)) {
    float limbs = palm ? ${float(LIMBS.fronds)} : ${float(LIMBS.boughs)}, bends = palm ? 0.7 * r * r : 0.0;
    float off = (fract((atan(q.y, q.x) + float(v_seed.x & 63) - bends) * limbs / 6.2832) - 0.5) * 6.2832 / limbs;
    float side = sign(off), fork = palm ? 0.0 : 0.3 * smoothstep(0.35, 1.0, r);
    float turn = atan(2.0 * (bends + side * fork));
    vec2 a = normalize(q);
    a = vec2(a.x * cos(turn) - a.y * sin(turn), a.x * sin(turn) + a.y * cos(turn));
    vec2 n = vec2(-a.y, a.x) * side;
    float times = length(q) * v_crown.y * (1.0 + far * GROWS), rib = abs(abs(off) - fork) * times * u_perMeter;
    float thick = 0.52 * max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
    if (rib < thick * (bare ? 2.6 - 1.8 * r : 1.0)) glyph = blade(a);
    else if (palm && rib < 0.8 * radius * r * (1.0 - r) * v_crown.y * u_perMeter) glyph = blade(a + n);
    // So that a thin limb stands out, the light keeps a little off it.
    else if (bare && rib < 4.0 * thick && !u_leaves) discard;
    dark = 1.0;
  }
  // What is painted on a street, and its kerbs, stay what they are.
  bool line = kept == '|' || kept == '/' || kept == '\\' || kept == '_' || kept == '-' || kept == '=' || kept == '#';
  line = line && max(was.r, max(was.g, was.b)) > 0.4;
  if (u_leaves) {
    if (glyph < 0) discard;
    if (line) put(kept, was.rgb * ${asVec3(SHADED.sun)}, seen);
    else put(glyph, ${asVec3(INK)} * dark, seen);
    return;
  }
  // The ground in the light, between them and round the shadow.
  vec4 dice = diceOf(cellHash(site() + ivec2(71, 13)));
  lit = lightAt(far);
  float round_ = 1.0 - smoothstep(0.95, 1.3, length(q) / radius);
  if (dice.x > (bare ? 0.8 : 1.5) * lit * round_) discard;
  bool spot = gap < 0.42 && !bare;
  vec3 color = max(was.rgb, ${asVec3(LIGHT)} * (spot ? 1.0 : 0.8) * (0.45 + 0.55 * lit));
  if (spot && gap < 0.12) kept = dice.y < 0.5 ? '*' : '+';
  // A pebble as bright as this would be somebody.
  else if (kept == ' ' || kept == '.' || kept == 'o') kept = spot || dice.y < lit ? ':' : '.';
  else if (kept == ',' && dice.y < lit) kept = ';';
  put(kept, color, seen);
}
`);
