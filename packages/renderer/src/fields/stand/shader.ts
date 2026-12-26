/**
 * The crops on a map that leans (drawing.ts). `tallFragment` works out how high each character of the
 * farmland stands, from the same plots, rows and fronts as the flat fields (../shader.ts), one texel a
 * character. `standFragment` then has a line of sight go down through those from each character of the
 * screen: on the crop's top it takes the very character that the flat fields have there, and where it
 * comes in under that, it sees the crop from the side, stalk by stalk.
 */
import { Front } from '../fronts';
import { Look } from '../farms';
import { drawingGlsl, letters } from '../../shaders/drawings';
import { float } from '../../shaders/float';
import { cellHashGlsl } from '../../shaders/hash';
import { HIGH, leaningGlsl, Shown, SHOWN, tiltGlsl } from '../../shaders/tilt';
import { HEDGE_TEXEL } from '../hedges';
import { crownOf, dikesGlsl, dikesNear, fieldsGlsl, hutGlsl, plotGlsl, rowsGlsl } from '../shader';
import { BENDS, HEDGE_HIGH, HUT_HIGH, tallGlsl } from './heights';

/** What stands on the farmland and isn't a crop: named as those are, by a number of its own. */
export const HEDGE_KIND = 200;
/** Between the rows of corn, and of cane, which closes over them: a share of how high those are. */
const BETWEEN = { corn: 0.12, cane: 0.8 } as const;
/** How steps of height one crop's own top may differ by, from place to place. */
const EVEN = 7;
/** How many steps a line of sight takes at most. */
const STEPS = 96;
/** Crowns on a bare stem: from which share of their height on there are leaves. */
const STEMS = { coconut: 0.82, abaca: 0.45, hedge: 0.3 } as const;

export const tallFragment = letters(/* glsl */ `${fieldsGlsl}${tiltGlsl}${tallGlsl}
void main() {
${plotGlsl}
  vec2 size = (to - from) * stretch, inside = (p - 0.5 * (from + to)) * stretch;
  int kind = look;
  float share = float(work.b * 256 + work.a) / 65535.0;
  bool own_ = false;             // a stem, under leaves; or it is on its way down
  // A field forgets its harvest all over: it comes up again everywhere at once.
  float high = (work.g & 3) == ${Front.settle} ? mix(tallOf(work.r, tone), tallOf(own.b, tone), share) : tallOf(look, tone);
  if ((work.g & 3) == ${Front.lanes} && done && !tonight) {
    // Behind the edge of the crop what they have just cut still comes down: a row of it at a time (twin of worked, ../fronts.ts).
    float falls = fallsOver(work.r);
    vec2 room = to - from, q = mix(p - from, room - (p - from), vec2(bvec2(work.g & 4, work.g & 8)));
    float count = max(1.0, floor(room.y / float(work.g >> 4) + 0.5)), gone = clamp(share, 0.0, 1.0) * count;
    float mine = min(count - 1.0, floor(q.y / room.y * count));
    float since = fract(gone) * room.x - (mod(mine, 2.0) > 0.5 ? room.x - q.x : q.x);
    if (mine == floor(gone) && since < falls) {
      kind = work.r;
      high = tallOf(kind, tone) * (1.0 - 0.9 * since / falls);
      own_ = true;
    }
  }
  if (look == ${Look.corn} || look == ${Look.tassels} || look == ${Look.cane} || look == ${Look.plumes}) {
${rowsGlsl}
    if (!top || !plant) high *= cane ? ${float(BETWEEN.cane)} : ${float(BETWEEN.corn)};
  }
  high *= 1.0 - wave * (rice ? ${float(BENDS.rice)} : ${float(BENDS.tall)});
  if (look == ${Look.abaca} || look == ${Look.coconut}) {
    // As ../shader.ts draws them: only where there is a leaf.
    bool palm = look == ${Look.coconut}, leaf;
    vec2 to_;
    float sway = 0.5 * wave * sin(u_time * 2.2 + 9.0 * plot), dice_;
    float out_ = max(cell.x, cell.y) > (palm ? 3.2 : 1.6) ? 9.0 : palm
      ? crownAt(inside + 60.0, ${crownOf('coconut')}, sway, max(cell.x, cell.y), to_, leaf, dice_)
      : crownAt(inside + 60.0, ${crownOf('abaca')}, sway, max(cell.x, cell.y), to_, leaf, dice_);
    if (out_ >= 1.0 || !leaf) high = 0.0;
    else {
      to_ = along * to_.x + away * to_.y;
      own_ = all(lessThanEqual(abs(to_), 0.5 * cell));
      // The leaves hang down from its middle.
      high *= 1.0 - 0.16 * out_ * out_;
    }
  }
  if (${dikesNear}) {
${dikesGlsl}
    if (path || side || bank || shelf || seam || rim) high = 0.0;
  }
  if (look == ${Look.yard}) {
${hutGlsl}
    float ridge_ = abs(hut.y) / eave.y;
    if (all(lessThan(abs(hut), eave)) && max(cell.x, cell.y) <= 2.2) high = mix(${float(HUT_HIGH.ridge)}, ${float(HUT_HIGH.eaves)}, ridge_);
  }
  int leaf_;
  vec3 tint;
  if (lies.seam > 1.5 && hedgeAt(lies, bytes(patch_ + ivec2(${HEDGE_TEXEL}, 0)).rg, cell, grain, speck, leaf_, tint)) {
    high = ${float(HEDGE_HIGH)};
    kind = ${HEDGE_KIND};
  }
  if (high < 0.05) discard;
  o_pick = vec4(floor(raisedOf(high) * ${HIGH}.0 + 0.5), kind, floor(wave * 255.0), floor(tone * 127.0) + (own_ ? 128.0 : 0.0)) / 255.0;
}
`);

export const standFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${tiltGlsl}${leaningGlsl}
uniform sampler2D u_tall;      // tallFragment's
uniform sampler2D u_flat;      // the picks as the flat fields are in them
uniform float u_top;           // what the highest of them counts as, m
uniform vec2 u_sun;            // the way to it over the ground, east and south
uniform float u_lit;           // how much brighter their sides are: 1 where the sunshine is still to come
uniform bool u_tells;          // for \`u_shown\`, not to be seen
ivec4 cropAt(ivec2 slot) {
  if (any(lessThan(slot, ivec2(0))) || any(greaterThanEqual(slot, textureSize(u_tall, 0)))) return ivec4(0);
  return ivec4(texelFetch(u_tall, slot, 0) * 255.0 + 0.5);
}
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy), foot = slot;
  vec2 mid = middle(), out_ = mid - u_tilt.xy;
  int steps = min(int(ceil(2.0 * max(abs(out_.x) / u_box.x, abs(out_.y) / u_box.y) * leanOf(u_top))), ${STEPS});
  float each = steps > 0 ? u_top / float(steps) : 0.0, raised = -1.0;
  ivec4 crop = ivec4(0);
  bool top = false;
  for (int i = steps; i >= 0 && raised < 0.0; i--) {
    float eye = float(i) * each, below = i > 0 ? eye - each : -1.0;
    ivec2 at = slot - riseAt(mid, eye);
    ivec4 one = cropAt(at);
    float high = float(one.r) / ${HIGH}.0;
    if (one.r == 0 || high <= below) continue;
    ivec2 over = slot - riseAt(mid, high);
    ivec4 there = cropAt(over);
    if (there.r > 0 && abs(there.r - one.r) <= ${EVEN} && there.g == one.g) {
      top = true; crop = there; foot = over; raised = high;
    } else if (high >= eye) {
      // One looks through under leaves, but for the stem that they are on.
      float bare = one.g == ${Look.coconut} ? ${float(STEMS.coconut)} : one.g == ${Look.abaca} ? ${float(STEMS.abaca)} : 0.0;
      if (eye < bare * high && one.a < 128) continue;
      crop = one; foot = at; raised = eye;
    }
  }
  if (raised < 0.0) discard;
  gl_FragDepth = 1.0 - clamp(raised / 128.0, 0.0, 1.0);
  if (u_tells) {
    // As a building's (shaders/drawings/tilt.ts): how far off it stands, and how high this is.
    o_pick = vec4(vec2(clamp(slot - foot, -127, 127) + 128), floor(raised * ${HIGH}.0 + 0.5), ${Shown.thing | SHOWN.covers}) / 255.0;
    return;
  }
  // Where a crown is over it, that goes on being told: the least bit off its depth, this isn't drawn there again.
  if (seenIn(slot).leaves) gl_FragDepth -= 0.0002;
  if (behindHouse(slot, raised)) discard;
  vec2 stands = mid - vec2(slot - foot) * u_box;
  vec4 seen = sceneAt(stands, log2(u_box.x));
  if (sparked(seen)) discard;
  int kind = crop.g;
  float share = clamp(raised * ${HIGH}.0 / float(crop.r), 0.0, 1.0), wave = float(crop.b) / 255.0, tone = float(crop.a & 127) / 127.0;
  bool falls = crop.a > 127 && (kind == ${Look.gold} || kind == ${Look.tassels} || kind == ${Look.plumes});
  bool rice = kind == ${Look.green} || kind == ${Look.gold};
  if (top && !falls) {
    o_pick = texelFetch(u_flat, foot, 0);
    if (u_focus) return;
    ivec2 step_ = ivec2(sign(out_) * step(0.4 * max(abs(out_.x), abs(out_.y)), abs(out_)));
    ivec4 before = cropAt(foot - step_);
    float bright = 1.0;
    // The slope of a wave that faces the middle is in the light, and the one behind it is not.
    if (rice) bright += 0.9 * clamp(float(cropAt(foot + step_).b - before.b) / 255.0, -0.45, 0.45);
    // So is the edge that a field ends in, over the wall that it is from the side.
    if (before.r == 0) bright = max(bright, 1.4);
    o_pick.rgb = min(o_pick.rgb * bright, vec3(1.0));
    return;
  }
  // Seen from the side: the wall that a field ends in, or a row of it over the gap to the next.
  // What is the same all the way up a stalk goes by the place that it stands on.
  uint stalk = cellHash((u_base + foot) & 4095), here = cellHash((u_base + foot) & 4095 ^ ivec2(int(raised * 2.0) * 37, 911));
  float own = float(stalk & 255u) / 255.0, grain = float(here & 255u) / 255.0, speck = float(here >> 8u & 255u) / 255.0;
  // A stalk is seen the way that everything leans: up the screen, across it, or aslant.
  vec2 way = abs(out_);
  int stem = way.x > 2.5 * way.y ? '-' : way.x < 0.6 * way.y ? '|' : out_.x * out_.y < 0.0 ? '/' : '\\', glyph = stem;
  vec3 color;
  if (falls) {
    // Halfway down it lies over, all of a row the same way.
    bool cane = kind == ${Look.plumes};
    glyph = grain < 0.45 ? '/' : grain < 0.8 ? '\\' : cane ? '=' : '~';
    color = (kind == ${Look.gold} ? vec3(1.0, 0.84, 0.4) : cane ? vec3(0.72, 0.8, 0.4) : vec3(0.92, 0.78, 0.4)) * (0.75 + 0.25 * speck);
  } else if (rice) {
    bool gold = kind == ${Look.gold}, ear = share > 0.55;
    glyph = ear ? (gold ? (own < 0.5 ? ';' : 'j') : (own < 0.6 ? stem : '"')) : own < 0.75 ? stem : ':';
    color = gold ? mix(vec3(0.74, 0.62, 0.24), vec3(1.0, 0.8, 0.3), share) : mix(vec3(0.26, 0.52, 0.18), vec3(0.42, 0.84, 0.3), share);
    color *= 0.78 + 0.22 * speck;
  } else if (kind == ${Look.corn} || kind == ${Look.tassels}) {
    // A stalk with a leaf to this side and then to that one, an ear half way up, and at last its tassel.
    bool dry = kind == ${Look.tassels}, leaf = grain < 0.42;
    float aged = dry ? smoothstep(0.1, 0.8, tone + 0.2 * (own - 0.5)) : 0.0;
    vec3 green = mix(vec3(0.3, 0.78, 0.3), vec3(0.88, 0.7, 0.36), aged);
    if (leaf) glyph = speck < 0.5 ? '/' : '\\';
    color = green * (leaf ? 1.0 : 0.8) * mix(0.55, 1.0, share);
    if ((dry || tone > 0.75) && abs(share - 0.36 - 0.7 * own) < 0.13 && own < 0.32) { glyph = '0'; color = mix(vec3(0.72, 0.9, 0.42), vec3(1.0, 0.84, 0.36), aged) * 0.92; }
    if (share > 0.88 && (dry || tone > 0.75)) { glyph = own < 0.6 ? '+' : 'v'; color = vec3(1.0, 0.86, 0.5); }
  } else if (kind == ${Look.cane} || kind == ${Look.plumes}) {
    // Bare canes with their joints, purple or yellow, and leaves over them.
    bool leaves = share > 0.6 - 0.2 * own;
    if (leaves) {
      glyph = grain < 0.35 ? '/' : grain < 0.7 ? '\\' : stem;
      color = vec3(0.46, 0.84, 0.4) * mix(0.55, 1.0, share);
      if (kind == ${Look.plumes} && share > 0.9 && own < 0.4) { glyph = '*'; color = vec3(0.94, 0.92, 0.88); }
    } else {
      glyph = speck < 0.22 ? (stem == '-' ? '=' : 'I') : stem;
      color = mix(vec3(0.72, 0.42, 0.56), vec3(0.82, 0.78, 0.4), own) * mix(0.55, 1.0, share / 0.6) * (0.85 + 0.15 * speck);
      if (own > 0.86) { glyph = ':'; color *= 0.5; }
    }
  } else if (kind == ${Look.yard}) {
    // Walls of woven split bamboo, under the eaves of the roof.
    bool eaves = share > 0.82;
    glyph = eaves ? '"' : ((foot.x + foot.y + int(raised * 1.5)) & 1) == 0 ? '#' : 'x';
    color = (eaves ? vec3(0.62, 0.46, 0.26) : vec3(0.86, 0.68, 0.42) * mix(0.55, 0.85, share)) * (0.86 + 0.14 * speck);
  } else if (kind == ${HEDGE_KIND}) {
    bool rods = share < ${float(STEMS.hedge)};
    if (!rods) {
      // The leaves or flowers that it has from above, in that light already.
      o_pick = texelFetch(u_flat, foot, 0);
      if (!u_focus) o_pick.rgb *= mix(0.55, 1.0, share) * (0.8 + 0.2 * speck);
      if (grain < 0.6) o_pick.a = float((grain < 0.25 ? '%' : grain < 0.45 ? '&' : '*') + 128) / 255.0;
      return;
    }
    glyph = own < 0.45 ? stem : ':';
    color = vec3(0.42, 0.34, 0.26);
  } else {
    // Cassava, abaca, and the trunk of a palm.
    bool palm = kind == ${Look.coconut}, bush = kind == ${Look.cassava} && share > 0.45;
    glyph = bush ? (grain < 0.5 ? '*' : '%') : stem;
    color = palm ? vec3(0.6, 0.52, 0.42) : bush ? vec3(0.34, 0.76, 0.34) : kind == ${Look.cassava} ? vec3(0.66, 0.36, 0.26) : vec3(0.44, 0.62, 0.32);
    color *= mix(0.55, 1.0, share) * (0.82 + 0.18 * speck);
    if (!palm && !bush && share > 0.6) { glyph = grain < 0.5 ? '/' : '\\'; }
  }
  // The side that is turned to the middle is lit as it lies to the sun.
  float light = clamp(lightOf(seen.rgb) * 6.2, 0.22, 1.0) * (falls || top ? 1.0 : 0.98 - 0.14 * dot(normalize(out_ + 0.001), u_sun));
  color = mix(color, moonlit(color, lightOf(seen.rgb)), 0.5);
  put(glyph, min(color * light * u_lit, vec3(1.0)), seen);
}
`);
