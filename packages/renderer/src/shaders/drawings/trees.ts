/**
 * Trees from above in characters (drawings/trees.ts), one quad each over the picks. A tree is drawn
 * from its trunk's own character outward, so it keeps its characters through a pan. Its kind says how:
 * leafy crowns are clumps of leaves lying over each other, each with the arcs of its rim and a sunny
 * side; palms, pines and bananas are what grows out from the middle.
 */
import { classId, MAX_CLASSES } from '../../classes';
import { SUB } from '../../glyphs/select';
import { CellBit } from '../../life/config';
import { FixturePart } from '../../life/fixtures';
import { LampState } from '../../life/lights';
import { skyNoiseGlsl } from '../../life/sky';
import { LIFE_AGENT_MASK } from '../../life/turn-signals';
import { CellState } from '../../picking';
import { drawingGlsl, letter } from '../drawings';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { treePlaceGlsl } from '../trees';

/** What a crown is drawn as: the city's looks (`TREE_LOOKS`), and more among them by its seed. */
const Kind = {
  round: 0,
  umbrella: 1,
  tiered: 2,
  flowering: 3,
  palm: 4,
  pine: 5,
  banana: 6,
  bamboo: 7,
  bush: 8,
} as const;

/** A kind's greens: in the sun, and in the shade. Trees of a kind lean to one or the other. */
// prettier-ignore
const GREENS: readonly (readonly [readonly number[], readonly number[]])[] = [
  [[0.62, 0.95, 0.3], [0.14, 0.5, 0.2]],
  [[0.8, 0.92, 0.36], [0.34, 0.56, 0.2]],
  [[0.5, 0.95, 0.46], [0.1, 0.5, 0.32]],
  [[0.6, 0.9, 0.32], [0.2, 0.5, 0.2]],
  [[0.66, 1.0, 0.36], [0.16, 0.56, 0.22]],
  [[0.42, 0.9, 0.66], [0.1, 0.44, 0.38]],
  [[0.78, 1.0, 0.3], [0.28, 0.66, 0.2]],
  [[0.84, 0.95, 0.38], [0.36, 0.58, 0.18]],
  [[0.52, 0.92, 0.34], [0.18, 0.54, 0.24]],
];
const vec3 = (list: readonly number[]) => `vec3(${list.map((n) => n.toFixed(2)).join(', ')})`;
/** Lets a shader name its characters as C does, by a letter between quotes. */
const lettered = (glsl: string) =>
  glsl.replace(/'(.)'/g, (_, character: string) => `${letter(character)}`);

export const inkTreeVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
flat out vec2 v_trunk;                 // the character it stands in
flat out float v_radius;               // canvas px
flat out float v_high;                 // m; bushes and woods stand on the ground, under nothing
flat out uint v_seed;
flat out int v_kind;
flat out vec2 v_lean;                  // how far the wind bends its rim, radii
flat out vec3 v_lit;
flat out vec3 v_deep;
flat out vec3 v_bloom;
void main() {
  Tree tree = placeTree();
  v_trunk = floor((tree.trunk + u_offset) / u_box);
  v_radius = tree.radius;
  v_high = u_grow == 0 ? a_tree.w : 0.0;
  v_seed = tree.seed;
  uint more = tree.seed >> 13u;
  float dice = float(tree.seed & 1023u) / 1024.0, tint = float(more & 63u) / 63.0;
  int kind = tree.look;
  if (u_grow == 2) kind = ${Kind.bush};
  // Woods are mostly round crowns: they are close enough together to be read as one.
  else if (u_grow == 1 && kind != ${Kind.palm} && (more & 3u) != 0u) kind = ${Kind.round};
  else if (kind == ${Kind.tiered} && (more & 1u) == 0u && v_radius < 3.6 * u_perMeter) kind = ${Kind.banana};
  else if (kind == ${Kind.umbrella} && (more & 3u) == 0u) kind = ${Kind.bamboo};
  v_kind = kind;
  const vec3 lit[${GREENS.length}] = vec3[](${GREENS.map(([lit]) => vec3(lit)).join(', ')});
  const vec3 deep[${GREENS.length}] = vec3[](${GREENS.map(([, deep]) => vec3(deep)).join(', ')});
  // Olive to blue-green, a little each way.
  vec3 lean = mix(vec3(1.2, 0.98, 0.75), vec3(0.75, 1.0, 1.2), tint);
  v_lit = lit[kind] * lean;
  v_deep = deep[kind] * lean;
  uint sort = more >> 6u & 7u;
  v_bloom = sort < 3u ? vec3(1.0, 0.34, 0.2) : sort < 5u ? vec3(1.0, 0.82, 0.25) : sort < 7u ? vec3(1.0, 0.4, 0.7) : vec3(0.78, 0.58, 1.0);
  float gust = 0.5 + 0.5 * sin(dot(u_meterOrigin + (tree.trunk + u_shift) / u_cell * u_meterStep, u_windDir) * 0.1 - u_time * 1.35);
  float beat = u_time * (1.1 + 0.5 * dice) + dice * 40.0;
  v_lean = u_wind * u_windDir * (0.08 * gust * gust + 0.03 * sin(beat));
  vec2 reach = 1.12 * v_radius / u_box + 2.0;
  vec2 at = v_trunk + 0.5 + (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * reach;
  // A bush of less than a character would only be a speck.
  gl_Position = v_radius <= (u_grow == 2 ? 0.8 * u_box.x : 0.0) ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const inkTreeFragment = lettered(/* glsl */ `${drawingGlsl}
flat in vec2 v_trunk;
flat in float v_radius;
flat in float v_high;
flat in uint v_seed;
flat in int v_kind;
flat in vec2 v_lean;
flat in vec3 v_lit;
flat in vec3 v_deep;
flat in vec3 v_bloom;
uniform int u_over[${MAX_CLASSES}];    // 1: a roof, over a crown that is no taller; 2: a sign, over it all
uniform sampler2D u_baseClass;         // the sub-cells without the crowns
uniform sampler2D u_baseAttr;
uniform sampler2D u_glyphs;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_shade;
uniform sampler2D u_light;
uniform vec3 u_sun;                    // toward it: east, south, up
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
uniform float u_lamps;
uniform int u_grow;
uniform bool u_held;                   // the legend has the trees in focus
${cloudUniformsGlsl}
float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${ambientGlsl}
const float TAU = 6.2831853;
float dice(int i) { return float(cellHash(ivec2(int(v_seed & 0xffffu), i)) & 1023u) / 1023.0; }

// The stroke of a line through this character, or -1 where the line is in the next one: n is the
// line's normal, and off how far the character's middle is past it, px. A rim bulges along n.
int stroke(vec2 n, float off, bool rim) {
  vec2 reach = n * u_box;
  vec2 far = abs(reach);
  if (max(far.x, far.y) * 0.5 < abs(off)) return -1;
  bool falls = n.x * n.y < 0.0;
  if (min(far.x, far.y) > (rim || far.y > far.x ? 0.66 : 0.4) * max(far.x, far.y)) return falls ? '\\' : '/';
  if (far.x > far.y) return !rim ? '|' : n.x < 0.0 ? '(' : ')';
  float low = -off / reach.y;
  if (far.x < 0.3 * far.y) return low < 0.22 ? '-' : '_';
  return low < -0.2 ? (falls ? '\`' : ''') : low < 0.22 ? '-' : falls ? '.' : ',';
}
// The stroke that runs the way of a.
int blade(vec2 a) {
  vec2 cell = abs(a) / u_box;
  return cell.x > 1.7 * cell.y ? '-' : cell.y > 1.7 * cell.x ? '|' : a.x * a.y > 0.0 ? '\\' : '/';
}

void main() {
  vec2 at = middle();
  vec4 seen = sceneAt(at, 1.0);
  if (sparked(seen)) discard;
  vec2 slot = floor(gl_FragCoord.xy) - v_trunk;
  vec2 px = slot * u_box;
  float wide = v_radius / u_box.x;     // characters from its trunk to its rim
  float out_ = length(px) / v_radius;
  px -= v_lean * min(out_ * out_, 1.4) * v_radius;
  vec2 p = px / v_radius;
  out_ = length(p);
  float one = u_box.x / v_radius;
  int glyph = -1;
  float light = 0.5, bloom = 0.0, wood = 0.0;
  vec3 sun = normalize(vec3(u_sun.xy, max(u_sun.z, 0.8)));
  bool blank = false;
  uint speck = cellHash(ivec2(slot) + ivec2(v_seed & 4095u, 77));
  float grain = float(speck & 255u) / 255.0;
  float sunny = dot(p, sun.xy);

  ivec2 step_ = ivec2(slot);
  bool even = (step_.x + step_.y & 1) == 0;
  bool leafy = v_kind < ${Kind.palm} || v_kind == ${Kind.bush};
  bool airy = v_kind == ${Kind.umbrella};
  int rims = -1;
  if (v_kind == ${Kind.palm} || v_kind == ${Kind.banana}) {
    // Small, its fronds go the eight ways a character's stroke runs cleanly; large, their own.
    bool palm = v_kind == ${Kind.palm}, small = wide < 9.0;
    float ways = small || !palm ? 8.0 : 6.0 + floor(dice(2) * (wide < 12.0 ? 1.99 : 2.99)), spin = small ? 0.0 : dice(1) * TAU;
    // They all curl over the same way.
    float curl = dice(3) < 0.5 ? -0.5 : 0.5;
    float best = 1e9;
    float turn = (small ? atan(p.y * u_box.x, p.x * u_box.y) : atan(p.y, p.x)) - spin;
    for (int k = -1; k <= 1; k++) {
      float i = floor(turn / TAU * ways + 0.5) + float(k);
      int id = int(mod(i, ways));
      float a = spin + i / ways * TAU;
      vec2 along = vec2(cos(a), sin(a));
      if (small) along = normalize(along * u_box);
      float long_ = (id & 1) == 0 ? 0.9 + 0.2 * dice(30 + id) : 0.75 + 0.25 * dice(30 + id);
      float t = out_ / long_;
      along = normalize(along + (small ? 0.0 : (dice(20 + id) - 0.5) * 0.25 + curl * t * t) * vec2(-along.y, along.x));
      vec2 n = vec2(-along.y, along.x);
      float off = dot(px, n);
      if (dot(p, along) < 0.0 || t > 1.0 || abs(off) > best) continue;
      best = abs(off);
      float leaf = v_radius * (palm ? 0.13 : 0.17) * sqrt(max(1.0 - pow(abs(t * 1.9 - 1.0), 3.0), 0.0));
      int rib = stroke(n, off, false);
      if (rib >= 0) { glyph = !palm && rib == '-' ? '=' : rib; light = 1.15 - 0.3 * t; }
      else if (abs(off) < leaf + 0.3 * u_box.x && out_ > 0.25) {
        float side = sign(off);
        bool upright = abs(n.x) * u_box.x > abs(n.y) * u_box.y;
        // Leaflets open off the rib, half a turn of the character's own box each way.
        vec2 rise = normalize(along / u_box), open_ = vec2(-rise.y, rise.x) * side;
        glyph = palm ? (small ? -1 : blade((rise + open_) * u_box)) : !upright ? '-' : n.x * side < 0.0 ? '(' : ')';
        light = (palm ? 0.12 : 0.5) + 0.3 * dot(n * side, sun.xy) - 0.1 * t;
      } else glyph = -1;
    }
    if (step_ == ivec2(0)) { glyph = palm ? '*' : 'o'; light = 1.2; }
    blank = best < 2.5 * u_box.x || out_ < 0.6;
  } else if (v_kind == ${Kind.pine}) {
    // Whorls of branches, one above the other, all pointing out.
    float star = 1.0 - 0.13 * (0.5 + 0.5 * cos(atan(p.y, p.x) * 10.0 + dice(1) * TAU));
    float r = out_ / star;
    float tier = r * clamp(floor(wide * 0.45), 1.0, 4.0);
    if (r < 1.0) {
      vec2 cell = p / u_box;
      float lean = abs(cell.x) / (abs(cell.x) + abs(cell.y) + 1e-5);
      glyph = lean > 0.7 ? (p.x < 0.0 ? '<' : '>') : lean < 0.3 ? (p.y < 0.0 ? '^' : 'v') : p.x * p.y > 0.0 ? '\\' : '/';
      light = 0.25 + 0.75 * fract(tier) + 0.35 * sunny;
      if (fract(tier) < 0.3 && wide > 4.0) { glyph = '.'; light = 0.1; }
    }
    if (step_ == ivec2(0)) { glyph = 'A'; light = 1.2; }
    blank = r < 1.0 + one;
  } else if (v_kind == ${Kind.bamboo}) {
    float r = out_ * (1.0 + 0.35 * dice(int(floor(atan(p.y, p.x) * 3.0 + 10.0))));
    if (r < 1.0 && grain < 1.1 - 0.6 * r * r) {
      float turn = atan(p.y, p.x) + (float(speck >> 8u & 255u) / 255.0 - 0.5) * 1.3;
      glyph = blade(vec2(cos(turn), sin(turn)));
      light = 0.55 + 0.4 * sunny + 0.5 * (float(speck >> 16u & 255u) / 255.0 - 0.5);
    }
    blank = r < 1.0 + one;
  } else if (wide < 3.4) {
    // Three rows at the most: too few for a rim to be traced.
    int half_ = wide < 1.9 ? 1 : int(wide + 0.5), col = abs(step_.x), row = abs(step_.y);
    if (row == 0 && col <= half_) {
      light = 0.55 + 0.45 * sunny;
      if (col == half_) rims = step_.x < 0 ? '(' : ')';
      glyph = wide < 0.9 && col > 0 ? -1 : 0;
    } else if (row == 1 && col < half_ && wide >= 1.9) {
      light = 0.5 + 0.45 * sunny;
      rims = col < half_ - 1 ? '-' : step_.y < 0 ? '.' : step_.x < 0 ? '\`' : ''';
      glyph = 0;
    }
    blank = row <= (wide < 1.9 ? 0 : 2) && col <= half_ + 1;
  } else {
    // Clumps of leaves, those toward the middle over the others.
    int rim = wide < 5.6 ? 1 : int(clamp(wide * 0.68, 4.0, 8.0));
    int all = rim < 3 ? 1 : rim < 5 ? rim + 1 : rim < 8 ? rim + 4 : rim + 5;
    float edge = 9.0, above = 9.0, high = 0.0;
    float spin = dice(1) * TAU;
    vec3 mine = vec3(0.0), last = vec3(0.0);
    for (int i = 0; i < 15; i++) {
      if (i >= all) break;
      bool outer = i < rim, top = !outer && i == all - 1;
      float r = (outer ? (rim < 5 ? 0.5 : 0.16 + 1.2 / float(rim)) : top ? 0.34 : 0.28) * (0.85 + 0.3 * dice(10 + i));
      if (rim == 1) r = 1.0;
      float far = outer ? 1.0 - r : top ? 0.06 : 0.42;
      float turn = spin + (outer ? float(i) / float(rim) * TAU + (dice(30 + i) - 0.5) * 0.4 : float(i) / float(all - rim - 1) * TAU);
      vec3 clump = vec3(p - far * vec2(cos(turn), sin(turn)), r);
      float d = length(clump.xy) - r;
      if (d < edge) { edge = d; last = clump; }
      if (d < 0.0) { mine = clump; above = 9.0; high = outer ? 0.0 : top ? 1.0 : 0.6; }
      else above = min(above, d);
    }
    // An umbrella is one flat canopy: only its outside has a rim, and its limbs show through.
    if (airy) {
      mine = out_ - 0.82 < edge ? vec3(p, 0.82) : last;
      edge = min(edge, out_ - 0.82);
    }
    if (edge < 0.0) {
      float off = length(mine.xy);
      vec2 n = off > 0.0 ? mine.xy / off : vec2(0.0, 1.0);
      light = 0.42 + 0.5 * dot(mine.xy, sun.xy) / mine.z + 0.3 * sunny + 0.22 * high;
      vec2 far = abs(n * u_box);
      rims = stroke(n, (off - mine.z) * v_radius + 0.5 * max(far.x, far.y), true);
      // Where one clump lies over the next, only its shaded side has a line, and a gap past it.
      if (dot(n, sun.xy) > 0.1 && edge * v_radius < -max(far.x, far.y)) rims = -1;
      glyph = above < 0.6 * one && !airy ? ' ' : 0;
      if (airy && rims < 0 && wide > 4.4 && out_ < 0.66) {
        float limbs = wide < 9.0 ? 5.0 : 7.0, limb = floor((atan(p.y, p.x) - spin) / TAU * limbs + 0.5);
        float way = spin + (limb + (dice(40 + int(mod(limb, limbs))) - 0.5) * 0.5) / limbs * TAU;
        vec2 across = vec2(-sin(way), cos(way));
        rims = stroke(across, dot(px, across), false);
        if (rims >= 0) wood = 1.0;
      }
    }
    blank = edge < 1.0 * one;
  }
  if (leafy && glyph == 0) {
    float level = light + (grain - 0.5) * 0.2;
    if (wide > 8.0 && rims < 0 && !airy) {
      // A large clump is sprays of leaves, six characters by three, each with a side in the shade.
      float row = floor(slot.y / 3.0), col = slot.x + 40.0 + 7.0 * dice(50 + int(row));
      vec2 spray = vec2(fract(col / 6.0), fract(slot.y / 3.0) + 0.1667) * 2.0 - 1.0;
      float leaves = 0.45 * dot(spray, sun.xy) - 0.35 * dot(spray, spray) + 0.4 * dice(int(row) * 37 + int(col / 6.0)) - 0.02;
      level += leaves;
      light += 0.5 * leaves;
    }
    if (rims >= 0) glyph = rims;
    else if (v_kind == ${Kind.flowering} || (v_kind == ${Kind.bush} && (v_seed & 3u) == 0u)) {
      glyph = level > 0.7 ? '@' : level > 0.3 ? '*' : ':';
      bloom = level > 0.3 ? 1.0 : 0.0;
    } else if (airy) {
      glyph = grain > 0.55 ? '.' : grain > 0.3 ? ':' : level > 0.4 ? '*' : ''';
    } else if (v_kind == ${Kind.tiered}) {
      glyph = even ? 'v' : level > 0.6 ? 'w' : ' ';
      bloom = grain > 0.92 ? 0.9 : 0.0;
    } else glyph = level < 0.15 ? '.' : level < 0.32 ? ':' : level < 0.5 ? '"' : '%';
    if (rims >= 0 && v_kind == ${Kind.flowering}) bloom = 0.3;
  }
  if (glyph < 0) {
    if (!blank) discard;
    glyph = ' ';
  }

  // What is over a crown: a taller roof, a sign, a bird; and its own lights hang in it.
  vec2 inCells = (at + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  ivec2 sub = clamp(ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_baseClass, 0) - 1);
  vec4 under = texelFetch(u_glyphs, cell, 0);
  float roof = texelFetch(u_baseAttr, sub, 0).r * 255.0;
  if (u_over[int(texelFetch(u_baseClass, sub, 0).r * 255.0 + 0.5)] == 1 && roof > 0.0 && v_high <= roof + 0.01) discard;
  int sign_ = int(under.g * 255.0 + 0.5) & 63;
  if (u_over[sign_] == 2) discard;
  if ((int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) == ${CellBit.bird}) discard;
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int hung = int(fixture.g * 255.0 + 0.5) & 63;
  if (fixture.a > 0.0 && (hung == ${FixturePart.festiveLight} || hung == ${FixturePart.carnivalLight})) {
    vec2 heart = (vec2(cell) + 0.5) * u_cell - u_shift;
    if (all(lessThanEqual(abs(at - heart), 0.5 * u_box))) {
      vec3 shine = sceneAt(heart, 0.0).rgb;
      put('*', shine / max(max(shine.r, max(shine.g, shine.b)), 0.2), seen);
      return;
    }
  }

  vec2 shades = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).rg;
  cloudShade = cloudAt(inCells);
  vec3 color = mix(mix(v_deep, v_lit, clamp(0.15 + 0.85 * light, 0.0, 1.1)), v_bloom * mix(0.8, 1.15, light), bloom);
  color = mix(color, vec3(0.62, 0.46, 0.3), wood);
  vec3 pigment = color;
  color = daylit(color) * mix(1.0, shades.g, 0.75);
  if (u_lamps > 0.0) {
    vec4 lamp = texture(u_light, inCells / vec2(textureSize(u_light, 0)));
    int sort = int(texelFetch(u_light, cell, 0).g * 255.0 + 0.5) & 7;
    if (sort != ${LampState.beam} && sort != ${LampState.dead})
      color += pigment * vec3(1.0, 0.78, 0.45) * lamp.r * u_lamps;
  }
  int state = int(under.b * 255.0 + 0.5) & 3;
  if (state != ${CellState.none} && (sign_ == ${classId('tree')} || sign_ == ${classId('tree_crown')})) color = mix(color, u_accent, state == ${CellState.hover} ? 0.25 : 0.5);
  // The scene has no mapped crowns to say so.
  if (u_grow == 0) seen.a = float(u_held);
  // Brighter than a character can be, it keeps its hue.
  put(glyph, color / max(1.0, max(color.r, max(color.g, color.b))), seen);
}
`);

/** What grows in rows and beds, and the floor of a wood, over their own ground (`classAt`). */
export const bedFragment = lettered(/* glsl */ `${drawingGlsl}
uniform sampler2D u_life;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
${cellHashGlsl}
void main() {
  vec2 at = middle();
  int cls = classAt(at);
  bool field = cls == ${classId('farmland')}, hedge = cls == ${classId('shrubs')}, bed = cls == ${classId('planting')};
  if (!field && !hedge && !bed && cls != ${classId('trees')}) discard;
  if ((int(texelFetch(u_life, ivec2((at + u_shift) / u_cell), 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0) discard;
  // Its light and its color over a few characters, without the scene's own glyphs.
  vec4 seen = sceneAt(at, log2(u_box.x));
  if (sparked(seen)) discard;
  ivec2 here = site();
  uint h = cellHash(here);
  float grain = float(h & 255u) / 255.0;
  float light = clamp(sqrt(lightOf(seen.rgb) * 3.0), 0.25, 1.0);
  vec3 hue = seen.rgb / max(max(seen.r, max(seen.g, seen.b)), 0.02);
  bool even = (here.y & 1) == 0;
  int glyph = grain < 0.2 ? ',' : grain < 0.35 ? '.' : ' ';
  vec3 color = vec3(0.3, 0.46, 0.22) * light;
  if (hedge) {
    glyph = grain < 0.75 ? '%' : '"';
    color = mix(vec3(0.26, 0.74, 0.3), vec3(0.5, 0.98, 0.4), float(h >> 8u & 255u) / 255.0) * light;
  } else if (bed) {
    // Flowers of a kind stand together, in leaves and bare earth.
    uint sort = cellHash(here >> ivec2(3, 2)) & 7u;
    if (grain < 0.24 && sort < 6u) {
      glyph = grain < 0.12 ? '*' : 'o';
      color = (sort < 2u ? vec3(1.0, 0.45, 0.68) : sort < 4u ? vec3(1.0, 0.84, 0.3) : sort < 5u ? vec3(1.0, 0.4, 0.28) : vec3(0.92, 0.9, 1.0)) * light;
    } else {
      glyph = grain < 0.6 ? '"' : grain < 0.8 ? ',' : '.';
      color = (grain < 0.8 ? vec3(0.34, 0.74, 0.3) : vec3(0.62, 0.45, 0.3)) * light;
    }
  } else if (field) {
    // Rows, and the gusts that run over them.
    float wave = sin(dot(vec2(here), u_windDir) * 0.22 - u_time * 1.6) * u_wind;
    bool wet = hue.b > hue.g;
    // Close enough, a tuft of three strokes to a plant; farther, a mark.
    bool tufts = u_box.x < 0.65 * u_perMeter;
    int part = (here.x + (tufts && (here.y & 2) == 0 ? 2 : 0)) & 3;
    if (!even) glyph = wet ? ((here.x + here.y / 2) % 3 == 0 ? '~' : '-') : (here.x & 1) == 1 ? '.' : ' ';
    else if (tufts) glyph = part == 3 ? ' ' : wave > 0.45 ? (u_windDir.x > 0.0 ? '/' : '\\') : part == 0 ? '\\' : part == 1 ? '|' : '/';
    else glyph = (here.x & 1) == 1 ? ' ' : wave > 0.35 ? ''' : '"';
    color = (even ? mix(vec3(0.5, 0.95, 0.35), hue, wet ? 0.0 : 0.45) * (0.85 + 0.25 * wave) : hue * 0.6) * light;
  }
  put(glyph, min(color, vec3(1.0)), seen);
}
`);
