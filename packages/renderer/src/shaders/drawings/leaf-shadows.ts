/**
 * Leaves in a streetlight, as they lie on the ground by night (drawings/leaf-shadows.ts). `leafShadow*` is
 * a quad a lamp and layer of a tree's leaves, in a target of a texel a character: each looks back along its
 * ray to the lamp for the leaves it passes through up in the crown, and is as dark as the share of all the light
 * there is that they keep off (light-field.ts). `leafShadedFragment` then puts them on the picks once, the
 * light between them, and what houses shade.
 *
 * A leaf `z` m up under a lamp `H` m up lies H ÷ (H − z) times as far from the lamp's foot as it hangs, and
 * is that much larger; the wider the lamp, the more its edges run. Written accounts of leaf shade have the
 * rest: small gaps throw round spots of light, and bare trees throw branching shadows.
 */
import { MAX_CLASSES } from '../../classes';
import { SUB } from '../../glyphs/select';
import { GUST, gustGlsl } from '../../life/gusts';
import { LAMP_SHADE } from '../../life/lamp-shadows';
import { SEEN, seenGlsl } from '../../life/light-sources';
import { LampState } from '../../life/lights';
import { skyNoiseGlsl } from '../../life/sky';
import { cutGlsl } from '../../power/mark';
import { asVec3, drawingGlsl, letter, letters } from '../drawings';
import { float } from '../float';
import { lampSwitchGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { SHADED } from './clouds';
import { LOOKED } from './lamp-shadows';
import { shadeGlsl } from './light-field';

/** How many trees the visitor shakes at once are looked for. */
export const SHAKEN = 3;

const LEAF = {
  /** How far apart the leaves are up in the crown, m, and on the ground at least, characters. */
  apart: 0.85,
  least: 6.4,
  /** Half as long and as wide as they are, of that. */
  long: 0.66,
  wide: 0.46,
  /** The share of places with a leaf in one layer, in the middle of a crown and at its rim. */
  share: [0.75, 0.4],
} as const;
/** What a house leaves of the color of the ground behind it, where no other lamp shines. */
const BEHIND = [0.42, 0.45, 0.54] as const;
/** The characters a leaf is drawn with: the target holds which one, by its place here. */
const LEAVES = ["'", ',', '%', '&', '-', '|', '/', '\\'] as const;
/** How many fronds a palm's shadow has, and how many limbs a tree's without leaves. */
const LIMBS = { fronds: 9, boughs: 6 } as const;
/** How far a crown leans, m under a press of 1 (life/gusts.ts `pressAt`), and at most, of its radius. */
const LEAN = { far: 1.9, most: 0.42 } as const;
/** The light between the leaves, and the leaves' shadows. */
const LIGHT = [1, 0.8, 0.46] as const;
const INK = [0.13, 0.15, 0.24] as const;

export const leafShadowVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_lamp;   // where its head is, its byte (life/lights.ts), and how high it hangs, m
layout(location = 1) in vec4 a_tree;   // its trunk; the radius of this layer of its leaves, m; its seed
layout(location = 2) in vec4 a_kind;   // whether it is a palm, how many of its leaves it has, how high up they are, m, and how plain their shadow is
layout(location = 3) in vec2 a_light;  // how far the lamp's light is followed, m, and how strong it is, candela
uniform vec4 u_place;                  // those places to canvas px
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_perMeter;
uniform float u_time;
uniform float u_lampDay;
uniform bool u_shimmer;
uniform float u_near;
uniform sampler2D u_light;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec4 u_shaken[${SHAKEN}];             // where the visitor shakes a tree, and how far it swings, and late, m
flat out vec4 v_at;                    // the lamp's foot and the trunk, canvas px
flat out vec4 v_crown;                 // the layer's radius, m; how much larger it is thrown; palm; leaves
flat out ivec2 v_seed;                 // the tree's, and the lamp's byte
flat out vec4 v_light;                 // the lamp: candela, how high up and how far it is followed, m; and how plain the shadow is
flat out vec4 v_air;                   // how the air presses on the tree, and did a moment ago
flat out vec4 v_ends;                  // and on its upwind and its downwind rim
flat out vec2 v_swing;
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
${lampSwitchGlsl}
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
  float on = lamps() * switchedOn(byte_);
  // Half as deep as its pool's stutter, as so much ground should not flash.
  if (u_shimmer && (byte_ & 7) == ${LampState.flicker}) on *= 0.5 + 0.5 * lampStutter(byte_ >> 3);
  if (on * u_near < 0.02) return;
  vec2 stem = (trunk - lamp) / u_perMeter;
  float radius = a_tree.z, times = a_lamp.w / (a_lamp.w - a_kind.z);
  v_light = vec4(a_light.y * on, a_lamp.w, a_light.x, a_kind.w * u_near);
  v_at = vec4(lamp, trunk);
  v_crown = vec4(radius, times, a_kind.xy);
  v_seed = ivec2(int(a_tree.w), byte_);
  vec2 ground = u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep, rim = u_windDir * radius;
  v_air = vec4(pressAt(trunk, ground), u_wind * gustOver(ground + u_windDir * u_wind * ${float(GUST.speed * 0.8)}) * u_windDir);
  v_ends = vec4(pressAt(trunk - rim * u_perMeter, ground - rim), pressAt(trunk + rim * u_perMeter, ground + rim));
  v_swing = vec2(0.0);
  for (int i = 0; i < ${SHAKEN}; i++)
    if (distance(u_shaken[i].xy, trunk) < u_perMeter) v_swing += u_shaken[i].zw;
  // All that is within the light and within what the crown shades, with room to lean.
  float reach = a_light.x * u_perMeter;
  vec2 heart = lamp + stem * times * u_perMeter, size = vec2(1.6 * radius * times * u_perMeter);
  vec2 low = max(heart - size, lamp - reach), high = min(heart + size, lamp + reach);
  if (any(greaterThan(low, high))) return;
  vec2 at = mix(floor((low + u_offset) / u_box), ceil((high + u_offset) / u_box), vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

const leafNumber = (glyph: string) => `${LEAVES.indexOf(glyph as (typeof LEAVES)[number])}`;

export const leafShadowFragment = /* glsl */ `${drawingGlsl}
flat in vec4 v_at;
flat in vec4 v_crown;
flat in ivec2 v_seed;
flat in vec4 v_light;
flat in vec4 v_air;
flat in vec4 v_ends;
flat in vec2 v_swing;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
${cellHashGlsl}
${shadeGlsl}${seenGlsl}
vec4 diceOf(uint h) { return vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0; }
// The stroke that runs the way of a.
int blade(vec2 a) {
  vec2 cell = abs(a) / u_box;
  return cell.x > 1.7 * cell.y ? ${leafNumber('-')} : cell.y > 1.7 * cell.x ? ${leafNumber('|')} : a.x * a.y > 0.0 ? ${leafNumber('\\')} : ${leafNumber('/')};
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
// How much of the lamp's light comes to the ground so far from its foot, lux (life/light-sources.ts \`groundLight\`).
float lightAt(float far) {
  float square = far * far + v_light.y * v_light.y;
  return v_light.x * v_light.y / (square * sqrt(square)) * (1.0 - smoothstep(${float(LAMP_SHADE.fades)}, 1.0, far / v_light.z));
}
void main() {
  vec2 at = middle();
  ivec2 slot = ivec2(gl_FragCoord.xy);
  // Back along the ray, into the crown as it would stand without the wind.
  vec2 g = (at - v_at.xy) / u_perMeter, stem = (v_at.zw - v_at.xy) / u_perMeter;
  float far = length(g), radius = v_crown.x;
  vec3 field = fieldAt(slot);
  float all = field.x;
  // Whose light it is that a house stops is not known: where some is gone, some of this one's is.
  float light = min(lightAt(far) * (all + ${float(SEEN.from)}) / (field.y + ${float(SEEN.from)}), all);
  if (light < 0.1) discard;
  vec2 q = g / v_crown.y - stem, still = q;
  for (int i = 0; i < 3; i++) q = still - leanAt(q);
  if (length(q) > 1.35 * radius) discard;

  float apart = max(${float(LEAF.apart)}, ${float(LEAF.least)} * u_box.x / (u_perMeter * v_crown.y));
  ivec2 mid = ivec2(floor(q / apart)), own = ivec2(v_seed.x & 4095, v_seed.x >> 12);
  float gust = min(length(v_air.xy) + 0.4 * max(u_wind - 0.6, 0.0), 1.5), nearest = 1.0, gap = 9.0;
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
    vec2 lies = (stem + leaf) * v_crown.y;
    float fall = smoothstep(0.1, 0.5, lightAt(length(lies)));
    // It stirs a little always, and tosses in a gust, each to its own beat.
    vec2 stir = 0.09 * (0.6 + u_wind) * vec2(sin(u_time * (0.7 + 0.5 * more.x) + 6.3 * more.y), cos(u_time * (0.6 + 0.5 * more.y) + 6.3 * more.x));
    stir += 0.24 * gust * vec2(sin(u_time * (4.0 + 2.0 * more.z) + 6.3 * more.w), cos(u_time * (3.6 + 2.0 * more.w) + 6.3 * more.z));
    vec2 now = (stem + leaf + leanAt(leaf) + stir * apart) * v_crown.y;
    // By whole characters, so that it keeps its shape on its way.
    vec2 off = vec2(slot - ivec2(floor((v_at.xy + now * u_perMeter + u_offset) / u_box))) * u_box;
    float size = apart * v_crown.y * u_perMeter * (0.8 + 0.4 * more.z);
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
      glyph = broad < 0.8 * thick ? blade(a) : abs(w) > 0.72 ? (off.y > 0.0 ? ${leafNumber("'")} : ${leafNumber(',')}) : more.x < 0.6 ? ${leafNumber('%')} : ${leafNumber('&')};
    } else gap = min(gap, length(off) / size);
  }
  // A palm has fronds instead, which curl over one way and narrow to their tips; and one that has
  // dropped its leaves, bare limbs that fork.
  bool palm = v_crown.z > 0.5, bare = !palm && v_crown.w < 0.6;
  float r = length(q) / radius;
  bool clear_ = false;
  if (glyph < 0 && r > 0.1 && r < 1.0 && (palm || bare) && diceOf(cellHash(site())).x < 2.0 * light) {
    float limbs = palm ? ${float(LIMBS.fronds)} : ${float(LIMBS.boughs)}, bends = palm ? 0.7 * r * r : 0.0;
    float off = (fract((atan(q.y, q.x) + float(v_seed.x & 63) - bends) * limbs / 6.2832) - 0.5) * 6.2832 / limbs;
    float side = sign(off), fork = palm ? 0.0 : 0.3 * smoothstep(0.35, 1.0, r);
    float turn = atan(2.0 * (bends + side * fork));
    vec2 a = normalize(q);
    a = vec2(a.x * cos(turn) - a.y * sin(turn), a.x * sin(turn) + a.y * cos(turn));
    vec2 n = vec2(-a.y, a.x) * side;
    float times = length(q) * v_crown.y, rib = abs(abs(off) - fork) * times * u_perMeter;
    float thick = 0.52 * max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
    if (rib < thick * (bare ? 2.6 - 1.8 * r : 1.0)) glyph = blade(a);
    else if (palm && rib < 0.8 * radius * r * (1.0 - r) * v_crown.y * u_perMeter) glyph = blade(a + n);
    // So that a thin limb stands out, the light keeps a little off it.
    else if (bare && rib < 4.0 * thick) clear_ = true;
    dark = 1.0;
  }
  // The light between them and round the shadow, and none where it is dark.
  float shade = glyph < 0 ? 0.0 : clamp(darkOf(light, all), 0.0, 1.0) * v_light.w;
  float lit = glyph >= 0 || clear_ ? 0.0 : seenOf(light) * v_light.w * (1.0 - smoothstep(0.95, 1.3, r));
  // Of two that fall on one place the darker one is seen: how dark, how light, where a spot of light is,
  // and which leaf, with how dark it is above that.
  float spot = bare || lit <= 0.0 ? 0.0 : gap < 0.12 ? 1.0 : gap < 0.42 ? 0.5 : 0.0;
  o_pick = vec4(shade * clamp(dark, 0.0, 1.0), lit, spot, glyph < 0 ? 0.0 : (floor(shade * 15.0) * 16.0 + float(glyph) + 1.0) / 255.0);
}
`;

/** Puts them on the ground, whose characters are still in the picks of whoever moves. */
export const leafShadedFragment = letters(/* glsl */ `${drawingGlsl}
uniform sampler2D u_picks;             // the ground's characters
uniform sampler2D u_leaf;              // what \`leafShadowFragment\` has worked out
uniform sampler2D u_subAttr;
uniform float u_near;
uniform bool u_floor[${MAX_CLASSES}];      // the classes that are ground, or 1: a roof where it has a height
uniform int u_over[${MAX_CLASSES}];
${cellHashGlsl}
${shadeGlsl}${seenGlsl}
const int LEAVES[${LEAVES.length}] = int[${LEAVES.length}](${LEAVES.map((glyph) => letter(glyph)).join(', ')});
bool roofed(vec2 at) {
  ivec2 sub = ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  return u_over[classAt(at)] == 1 && texelFetch(u_subAttr, clamp(sub, ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r > 0.0;
}
void main() {
  vec2 at = middle();
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec4 leaf = texelFetch(u_leaf, slot, 0);
  vec3 field = fieldAt(slot);
  // What a house keeps off, of all the light that would be there.
  float left = mix(1.0, (field.x + ${float(SEEN.from)}) / (field.y + ${float(SEEN.from)}), u_near);
  if (leaf.r + leaf.g <= 0.0 && left > 0.95) discard;
  vec4 seen = sceneAt(at, 1.0), was = texelFetch(u_picks, slot, 0);
  int code = int(was.a * 255.0 + 0.5), kept = code & 127;
  if (sparked(seen) || !u_floor[classAt(at)] || roofed(at)) discard;
  // The walls that are seen south east of a roof (roofs.ts), and their windows.
  if ((kept == '#' || kept == '"') && (roofed(at - u_box) || roofed(at - 2.0 * u_box) || roofed(at - 3.0 * u_box))) discard;
  uint hash = cellHash(site() + ivec2(71, 13));
  vec4 dice = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
  float peak = max(was.r, max(was.g, was.b));
  // What is painted on a street, and its kerbs, stay what they are.
  bool line = kept == '|' || kept == '/' || kept == '\\' || kept == '_' || kept == '-' || kept == '=' || kept == '#';
  line = line && peak > 0.4;
  float looked = seenOf(field.x);
  int which = (int(leaf.a * 255.0 + 0.5) & 15) - 1;
  // Where another light shines into the shadow its leaves get fewer and paler, one by one.
  if (which >= 0 && leaf.r > 0.1 + 0.24 * dice.z) {
    if (line) put(kept, was.rgb * mix(vec3(1.0), ${asVec3(SHADED.sun)}, leaf.r), seen);
    // Where the ground is hardly lit their own characters would shine in the dark: it is only dimmer.
    else if (looked < ${float(LOOKED.faint)}) o_pick = vec4(was.rgb * mix(vec3(1.0), ${asVec3(SHADED.sun)}, leaf.r), was.a);
    else put(LEAVES[which], mix(was.rgb * ${asVec3(SHADED.sun)}, ${asVec3(INK)}, 0.4 + 0.6 * leaf.r) * mix(0.5, 1.0, smoothstep(${float(LOOKED.faint)}, ${float(LOOKED.full)}, looked)), seen);
    return;
  }
  if (leaf.g <= 0.0 || dice.x > 1.5 * leaf.g) {
    if (left > 0.95) discard;
    o_pick = vec4(was.rgb * mix(${asVec3(BEHIND)}, vec3(1.0), left), was.a);
    return;
  }
  bool spot = leaf.b > 0.25;
  vec3 color = max(was.rgb, ${asVec3(LIGHT)} * (spot ? 1.0 : 0.8) * (0.3 + 0.7 * leaf.g));
  if (leaf.b > 0.75) kept = dice.y < 0.5 ? '*' : '+';
  // A pebble as bright as this would be somebody.
  else if (kept == ' ' || kept == '.' || kept == 'o') kept = spot || dice.y < leaf.g ? ':' : '.';
  else if (kept == ',' && dice.y < leaf.g) kept = ';';
  put(kept, color, seen);
}
`);
