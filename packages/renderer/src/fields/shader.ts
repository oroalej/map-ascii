/**
 * The paddies, a character each (drawings.ts): what a plot is covered with, how far its work has got,
 * the dikes between them, and the waves the wind sends through standing rice.
 */
import { classId } from '../classes';
import { FITS } from '../characters';
import { gustGlsl } from '../life/gusts';
import { frontGlsl as rainFrontGlsl } from '../life/rain-front';
import { skyNoiseGlsl } from '../life/sky';
import { float } from '../shaders/float';
import { drawingGlsl, letters } from '../shaders/drawings';
import { soilGlsl } from '../shaders/drawings/soil';
import { cellHashGlsl } from '../shaders/hash';
import { BURN } from './burning';
import { Front, frontGlsl } from './fronts';
import { Look } from './farms';
import { HUT, LAND } from './land';
import { layGlsl } from './lay-glsl';
import { HEDGE_KIND, HEDGE_TEXEL, hedgeGlsl } from './hedges';
import { mirrorGlsl } from './mirror';
import { nightGlsl } from './night';
import { PATCH, STRIP_BITS } from './plots';

/** Half the width of a dike, m: between two plots, and between two farms, where people walk. */
export const DIKES = { plot: 0.3, farm: 0.75 } as const;
/** From how much ground to a character, m, there are only patches, without their dikes. */
const PATCHWORK = 2.9;
/** Where a pasture is worn to bare earth: patches of some 16 and 5 m, where their noise is high, and how much lower that may be in the driest weeks. */
const WORN = { cells: [512, 1638], purpose: 0x5a11, from: 0.64, dry: 0.1 } as const;
/**
 * The waves the wind sends through rice: lattice cells round the sky's wrap, some 10 m each, and how
 * far to either side the samples lie that make a crest long, m.
 */
const WAVES = { cells: 819, side: 7, samples: 2, purpose: 0x51ce } as const;
/** Between how much ground to a character, m, the waves fade: farther off they are too few characters long. */
const CALM = [3.5, 7] as const;
/**
 * A line of fire in the straw: how deep its flames are, m, and at least so many characters; how far
 * behind it there are embers, m; and how often a flame turns into another one, 1/s: no more than twice
 * a second, as every other light here.
 */
const FLAMES = { deep: 1.8, characters: 1.6, embers: 10, rate: 2 } as const;
/** How far apart they stand, m, how far their leaves reach, and how many each has. */
const CROWNS = {
  abaca: { apart: 3.1, reach: 1.9, leaves: 7 },
  coconut: { apart: 7.6, reach: 4.1, leaves: 11 },
} as const;
/** Those numbers, as `crownAt` takes them. */
export const crownOf = (kind: keyof typeof CROWNS) =>
  Object.values(CROWNS[kind]).map(float).join(', ');

/** What a shader of the fields starts with: all that `plotGlsl` and the like below ask for. */
export const fieldsGlsl = /* glsl */ `${drawingGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_time;
uniform float u_rain;
uniform sampler2D u_plots;
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
${mirrorGlsl}${nightGlsl('farms')}
${frontGlsl}
${rainFrontGlsl}
${layGlsl}
${soilGlsl}
uniform float u_dry;           // the share of the grass that is straw
uniform float u_heat;          // 0-1: how well a line of fire in the straw burns
uniform float u_home;          // 0-1: how bright the lamp of a farm hut is
ivec4 bytes(ivec2 at) { return ivec4(texelFetch(u_plots, at, 0) * 255.0 + 0.5); }
// How high a wave stands over a place, 0-1: noise the wind carries along, drawn out across its way.
float waveAt(vec2 meters) {
  vec2 side = vec2(-u_windDir.y, u_windDir.x) * ${float(WAVES.side)};
  float sum = 0.0;
  for (int i = -${WAVES.samples}; i <= ${WAVES.samples}; i++)
    sum += skyNoise(meters - u_gustOffset + side * float(i), ${WAVES.cells}, ${WAVES.purpose}u);
  return smoothstep(0.52, 0.68, sum / ${float(2 * WAVES.samples + 1)});
}
// The character for a line that runs that way on the ground: a lying one, an upright one or a slash.
int stroke(vec2 way, vec2 wide, int flat_, int up) {
  vec2 cells = abs(way) / wide;
  if (cells.y < 0.42 * cells.x) return flat_;
  if (cells.x < 0.42 * cells.y) return up;
  return way.x * way.y < 0.0 ? '/' : '\\';
}
// How much ground a line one character thick takes across itself, m.
float thick(vec2 across, vec2 wide) { return max(abs(across.x) * wide.x, abs(across.y) * wide.y); }
${hedgeGlsl}
// A plant that is all leaves round its middle, seen from above: which way its leaf there points, and
// how far out that is, 0-1, or beyond.
float crownAt(vec2 at, float apart_, float reach_, float leaves, float sway, float coarse, out vec2 to, out bool leaf, out float own) {
  float out_ = 9.0;
  leaf = false; to = vec2(1.0, 0.0); own = 0.0;
  // One that stands off its place may reach over from beside.
  vec2 here = floor(at / apart_);
  for (int i = 0; i < 9; i++) {
    vec2 of = here + vec2(i % 3 - 1, i / 3 - 1);
    uint dice = cellHash(ivec2(of) + 5021);
    vec2 off = at - (of + 0.5 + 0.34 * (vec2(dice & 255u, dice >> 8u & 255u) / 255.0 - 0.5)) * apart_;
    float size = reach_ * (0.72 + 0.4 * float(dice >> 16u & 255u) / 255.0), far = length(off) / size;
    if (far >= out_ || far >= 1.0) continue;
    out_ = far; to = off; own = float(dice >> 24u) / 255.0;
    // Of a few characters each is a leaf, or no star would be left of it.
    leaf = far < 0.3 || size < 2.8 * coarse || cos(leaves * atan(off.y, off.x) + 6.28 * own + sway * (1.0 + 2.0 * far)) > mix(-0.75, 0.25, far);
  }
  return out_;
}
`;
/** Finds the plot under a character: where in it that is, what covers it, how far along that is, and the wind in it. */
export const plotGlsl = /* glsl */ `  vec2 at = middle();
  if (classAt(at) != ${classId('farmland')}) discard;
  vec4 seen = sceneAt(at, log2(u_box.x));
  if (sparked(seen)) discard;
  vec2 meters = u_meterOrigin + (at + u_shift) / u_cell * u_meterStep;
  // Which field it is in, which block and farm of that, and where in the farm: along it, and across.
  vec2 cell = u_box / u_perMeter;
  Lies lies;
  if (!layAt(u_ground + (at + u_shift) / u_cell * u_meterStep, lies)) discard;
  vec2 p = lies.p, along = lies.along, away = lies.away, stretch = vec2(lies.stretch, 1.0);
  ivec2 patch_ = lies.patch_;
  ivec4 cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, 0));
  bool turned_ = cut.a > 127;
  if (turned_) { p = p.yx; stretch = stretch.yx; vec2 swap = along; along = away; away = swap; }
  // How much of it a line of characters across it takes, and one along it, m.
  vec2 wide = vec2(thick(along, cell), thick(away, cell)) / stretch;
  int half_ = p.y < ${float(LAND.deep)} ? 0 : 1;
  p.y -= float(half_) * ${float(LAND.deep)};
  cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2));
  float border = float(cut.b) * 0.5;
  int row = p.y < border ? 0 : 1;
  if (row == 1) cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2 + 1));
  // Long strips have nothing between their pieces, and some nothing between the two of a farm.
  bool strips = cut.a == ${STRIP_BITS.two} || cut.a == ${STRIP_BITS.one}, joined = cut.a == ${STRIP_BITS.one};
  vec2 cuts = vec2(cut.rg) * (strips ? 1.0 : 0.5);
  int col = p.x < cuts.x ? 0 : p.x < cuts.y ? 1 : 2;
  vec2 from = vec2(col == 0 ? 0.0 : col == 1 ? cuts.x : cuts.y, row == 0 ? 0.0 : border);
  vec2 to = vec2(col == 0 ? cuts.x : col == 1 ? cuts.y : lies.long_, row == 0 ? border : ${float(LAND.deep)});
  ivec2 texel = patch_ + ivec2(col * ${PATCH.plot}, half_ * 2 + row);
  ivec4 work = bytes(texel), own = bytes(texel + ivec2(1, 0));
  if (own.a == 0) discard;
  float tone = float(own.r) / 255.0, plot = float(own.g) / 255.0;

  ivec2 here = site();
  uint h = cellHash(here);
  float grain = float(h & 255u) / 255.0, speck = float(h >> 8u & 255u) / 255.0;
  // The day, the clouds and the lamps, off the scene under it.
  float light = clamp(lightOf(seen.rgb) * 6.2, 0.22, 1.0);
  bool even = (here.y & 1) == 0;
  // Which row of the plot it is in, and which place in that: what is planted in rows goes by them.
  ivec2 row_ = ivec2(floor((p - from) / wide));
  bool ridge = (row_.y & 1) == 0;
  bool close = u_box.x < ${float(FITS.crops)} * u_perMeter;

  float rough = (work.g & 3) == ${Front.flow} ? 2.0 * skyNoise(meters, 1024, 77u) - 1.0 : 0.0;
  bool done = worked(p - from, to - from, work.g & 3, bvec2(work.g & 4, work.g & 8), float(work.g >> 4),
    float(work.b * 256 + work.a) / 65535.0, grain, rough);
  // Straw that burns tonight, or did: the line creeps along the plot (twin of lineAt, burning.ts).
  bool tonight = min(work.r, own.b) == ${Look.stubble} && max(work.r, own.b) == ${Look.burnt};
  float behind = -99.0;
  if (tonight && (work.g & 3) == ${Front.lanes}) {
    float into_ = (work.g & 4) != 0 ? to.x - p.x : p.x - from.x, long_ = to.x - from.x;
    float uneven = 1.3 * skyNoise(meters, 1638, 0x3f1bu) + 0.7 * skyNoise(meters, 4096, 0x71c3u) - 1.0;
    behind = float(work.b * 256 + work.a) / 65535.0 * (long_ + ${float(2 * BURN.ragged)}) - ${float(BURN.ragged)} + ${float(BURN.ragged)} * uneven - into_;
    done = behind > 0.0;
  }
  int look = done ? own.b : work.r;
  // It was still straw today, so no shoots are up.
  if (tonight && look == ${Look.burnt}) tone = 0.0;

  bool grass = look == ${Look.pasture};
  bool rice = look >= ${Look.seedlings} && look <= ${Look.gold};
  bool wet = look == ${Look.water} || look == ${Look.seedlings};
  bool tall = look >= ${Look.cassava} && look <= ${Look.coconut} || look == ${Look.corn} || look == ${Look.tassels} || look == ${Look.cane} || look == ${Look.plumes};
  vec2 press = vec2(0.0);
  float wave = 0.0;
  if (rice || wet || tall || grass) {
    press = pressAt(at, meters);
    wave = min(length(press), 1.0);
    float near = 1.0 - smoothstep(${CALM.map(float).join(', ')}, max(wide.x, wide.y));
    if (u_wind > 0.0 && near > 0.0 && !wet) wave = max(waveAt(meters) * min(1.25 * u_wind, 1.0) * near, wave);
    // A stalk here and there is ahead of the others.
    wave = clamp(wave + (speck - 0.5) * 0.25 * wave, 0.0, 1.0);
  }
`;
/** Of a yard: how far from the middle of the hut it is, and from there to its eaves. */
export const hutGlsl = /* glsl */ `    vec2 hut = inside - (vec2(plot, fract(plot * 7.3)) - 0.5) * 0.4 * size;
    vec2 eave = 0.5 * max(vec2(${float(HUT.long)}, ${float(HUT.deep)}), wide * stretch);
`;
/** Of corn and cane: whether a plant stands there, and how far that is grown. */
export const rowsGlsl = /* glsl */ `    bool cane = look == ${Look.cane} || look == ${Look.plumes}, old = look == ${Look.tassels} || look == ${Look.plumes};
    float grown = old ? 1.0 : tone;
    bool top = close ? row_.y % 3 != 2 : ridge;
    bool plant = cane ? grain < 0.35 + 0.9 * grown : ((row_.x + row_.y) & 1) == 0 || grown > 0.55;
`;
/** Near enough for dikes, and whether one is there. */
export const dikesNear = `max(wide.x, wide.y) < ${float(PATCHWORK * 1.65)}`;
export const dikesGlsl = /* glsl */ `    // A dike is at least a character wide, and always just one from farther off.
    vec2 reach_ = 0.5 * wide;
    float ends = min(p.x, lies.long_ - p.x), sides = min(p.y, ${float(LAND.deep)} - p.y);
    bool path = ends < max(${float(DIKES.farm)}, reach_.x), side = sides < max(${float(DIKES.farm)}, reach_.y);
    // Cattle go from one end of their grass to the other.
    bool open_ = !strips && (grass || look == ${Look.grazed});
    bool bank = !strips && !open_ && min(abs(p.x - cuts.x), abs(p.x - cuts.y)) < max(${float(DIKES.plot)}, reach_.x);
    bool shelf = !joined && !open_ && abs(p.y - border) < max(${float(DIKES.plot)}, reach_.y);
    // Where the fields of the next road or creek begin.
    bool seam = lies.seam < max(${float(DIKES.farm)}, 0.5 * thick(lies.across, cell));
    if (seam) path = side = bank = shelf = false;
    bool rim = false;
    for (int i = 0; i < 4; i++)
      rim = rim || classAt(at + vec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5) * u_box) != ${classId('farmland')};
`;

export const paddyFragment = letters(/* glsl */ `${fieldsGlsl}void main() {
${plotGlsl}  // As the wind turns through north or south they come round one after another.
  int over = (abs(press.x) > 0.0 ? press.x : u_windDir.x + 0.3 * (grain - 0.5)) < 0.0 ? '\\' : '/';

  // How far from the plot's middle it is, and how large that is, as the map lies.
  vec2 size = (to - from) * stretch, inside = (p - 0.5 * (from + to)) * stretch;
  vec2 off = along * inside.x + away * inside.y, span = abs(along) * size.x + abs(away) * size.y;

  int glyph = ' ';
  vec3 color = vec3(0.0);
  if (look == ${Look.dry}) {
    bool weed = grain < 0.16 + 0.22 * tone;
    glyph = weed ? (speck < 0.45 ? ',' : speck < 0.8 ? '"' : ''') : grain < 0.5 ? '.' : grain < 0.6 ? '-' : ' ';
    color = weed ? vec3(0.56, 0.66, 0.3) : soiled(vec3(0.62, 0.47, 0.3), at) * (0.7 + 0.3 * speck);
  } else if (wet) {
    // The sky in it (mirror.ts), which has a light of its own.
    glyph = mirrored(meters, off, span, texel, cell, press, color);
    color /= light;
    // Each time the drops come from so far down that nobody sees the same ones move over.
    float rain = max(u_rain, u_time > 0.0 ? frontRain(at) : 0.0);
    if (rain > 0.1 && float(cellHash(here + ivec2(0, int(u_time * 3.0) * 509)) & 255u) / 255.0 < 0.1 * rain) { glyph = 'o'; color = vec3(0.7, 0.85, 0.95); }
    if (look == ${Look.seedlings}) {
      // Planted by hand, in lines: a dot for each, thicker as they take.
      bool hill = ridge && (!close || row_.x % 3 != 2);
      if (hill && grain < 0.93 && !ofOrb(glyph)) {
        glyph = tone > 0.55 || speck < 0.3 ? '"' : ''';
        // Dark before a bright sky, but for a tip here and there that has the light.
        color = mix(vec3(0.5, 1.0, 0.36), vec3(0.9, 1.0, 0.62), 0.6 * wave) * (speck > 0.88 ? 1.0 : 1.0 - 0.6 * u_dusk);
      } else color *= mix(0.7, 1.0, u_dusk);
    }
  } else if (look == ${Look.soaked}) {
    glyph = grain < 0.3 ? ':' : grain < 0.5 ? '.' : grain < 0.62 ? '~' : grain < 0.72 ? ',' : ' ';
    color = grain >= 0.5 && grain < 0.62 ? skyOver(off, span, texel) / light : vec3(0.72, 0.56, 0.38) * (0.75 + 0.25 * speck);
  } else if (look == ${Look.mud}) {
    // Furrows, along the plot: the turned earth is darker than what the plow has yet to reach.
    glyph = ridge ? stroke(along, cell, grain < 0.8 ? '=' : '-', '|') : grain < 0.25 ? '.' : ' ';
    color = ridge ? soiled(vec3(0.5, 0.31, 0.19), at) * (0.8 + 0.35 * speck) : vec3(0.3, 0.33, 0.36);
  } else if (look == ${Look.stubble}) {
    // Cut short, in the lines it was planted in; it bleaches, and at last some green comes up.
    bool hill = ridge && (row_.x & 1) == 0;
    glyph = hill ? (grain < 0.7 ? ':' : ''') : grain < 0.28 ? '.' : grain < 0.34 ? '-' : ' ';
    color = mix(vec3(0.92, 0.76, 0.42), vec3(0.62, 0.54, 0.38), tone) * (0.7 + 0.3 * speck);
    if (tone > 0.6 && speck < (tone - 0.6) * 0.8) { glyph = ','; color = vec3(0.5, 0.78, 0.34); }
  } else if (look == ${Look.ridges} || look == ${Look.stalks}) {
    // Tilled in ridges, dry; and the same with what is left of the corn standing on them.
    glyph = !ridge ? (grain < 0.3 ? '.' : ' ') : stroke(along, cell, grain < 0.75 ? '-' : '=', '|');
    color = soiled(vec3(0.7, 0.45, 0.28), at) * (ridge ? 0.7 + 0.3 * speck : 0.6);
    if (look == ${Look.stalks} && ridge && (row_.x & 1) == 0) {
      glyph = grain < 0.55 ? 'x' : grain < 0.8 ? '/' : '.';
      color = vec3(0.86, 0.72, 0.42) * (0.7 + 0.3 * speck);
    }
  } else if (look == ${Look.trash}) {
    // The leaves of the cane, stripped where it stood.
    glyph = grain < 0.28 ? '~' : grain < 0.5 ? '-' : grain < 0.66 ? '_' : grain < 0.76 ? '/' : grain < 0.86 ? '\\' : ' ';
    color = mix(vec3(0.86, 0.76, 0.5), vec3(0.6, 0.5, 0.34), tone) * (0.65 + 0.35 * speck);
  } else if (look == ${Look.yard}) {
    // The hut, a ridge along its roof of nipa leaves, with swept earth round it, beds and banana plants.
    // Where it stands: twin of hutIn (land.ts).
${hutGlsl}    float far = length(hut / vec2(1.25, 1.0));
    // Its shadow, away from the light at the map's upper left.
    vec2 ground_ = along * hut.x + away * hut.y - cell, shade = vec2(dot(ground_, along), dot(ground_, away));
    vec2 to_;
    bool leaf;
    float own_, out_ = crownAt(inside + 40.0, 5.6, 2.1, 7.0, 0.0, max(cell.x, cell.y), to_, leaf, own_);
    if (all(lessThan(abs(hut), eave))) {
      vec2 left_ = eave - abs(hut);
      bool top = abs(hut.y) < 0.5 * wide.y * stretch.y, sunny = dot(away * hut.y, vec2(-0.6, -1.0)) > 0.0;
      bool rake = left_.x < wide.x * stretch.x, lip = left_.y < wide.y * stretch.y;
      glyph = max(cell.x, cell.y) > 2.2 ? '#' : top ? stroke(along, cell, '=', 'H') : rake ? stroke(away, cell, '=', '|')
        : lip ? stroke(along, cell, sunny ? '-' : '_', '|') : (row_.y & 1) == 0 ? '#' : '%';
      color = vec3(0.95, 0.72, 0.42) * (top ? 1.15 : (sunny ? 0.95 : 0.6) * (lip || rake ? 1.0 : 0.82)) * (0.86 + 0.14 * speck);
      if (u_home > 0.0) color += vec3(0.1, 0.06, 0.02) * u_home;
    } else if (all(lessThan(abs(shade), eave)) && cell.x < 1.2) {
      glyph = grain < 0.5 ? ':' : '.';
      color = vec3(0.24, 0.2, 0.17);
    } else if (out_ < 1.0 && leaf && far > 4.5) {
      to_ = along * to_.x + away * to_.y;
      glyph = out_ < 0.16 ? '@' : stroke(to_, cell, '-', '|');
      color = mix(vec3(0.46, 0.8, 0.3), vec3(0.72, 0.96, 0.44), out_) * (0.8 + 0.2 * own_);
    } else if (far < 6.2) {
      glyph = grain < 0.34 ? '.' : grain < 0.4 ? ',' : ' ';
      color = soiled(vec3(0.68, 0.5, 0.33), at) * (0.7 + 0.3 * speck);
      // Light falls out of its door at night.
      float glow = u_home * (1.0 - smoothstep(2.6, 6.0, length(hut - vec2(0.0, 2.6))));
      if (glow > 0.12) { glyph = grain < 0.6 ? '.' : ':'; color = mix(color, vec3(1.0, 0.68, 0.32) * 0.85 / light, glow); }
    } else {
      // Beds of greens, a kind to a bed, with a path between them.
      int bed = int(floor((p.x - from.x) * stretch.x / 3.4));
      uint kind = cellHash(ivec2(bed, texel.x * 7 + texel.y));
      if (fract((p.x - from.x) * stretch.x / 3.4) < 0.18) { glyph = grain < 0.3 ? '.' : ' '; color = soiled(vec3(0.62, 0.46, 0.3), at); }
      else {
        int crop = int(kind & 3u);
        glyph = !ridge ? (grain < 0.3 ? '.' : ' ') : crop == 0 ? '"' : crop == 1 ? '%' : crop == 2 ? '*' : ',';
        color = !ridge ? soiled(vec3(0.55, 0.4, 0.26), at) : (crop == 0 ? vec3(0.55, 0.95, 0.36) : crop == 1 ? vec3(0.3, 0.7, 0.34) : crop == 2 ? vec3(0.66, 0.86, 0.32) : vec3(0.42, 0.82, 0.5)) * (0.75 + 0.25 * speck);
      }
    }
  } else if (look == ${Look.cassava}) {
    // Knee high at first and then over a man's head: stars of narrow leaves in rows, red at the stalk.
    float grown = smoothstep(0.02, 0.6, tone);
    bool bush = ridge && (close ? row_.x % 3 != 2 : true) || grown > 0.75 && speck < 0.5;
    glyph = bush ? (grown < 0.3 ? ',' : grain < 0.42 ? '*' : grain < 0.8 ? '%' : 'x') : grain < 0.3 ? '.' : ' ';
    color = bush ? mix(vec3(0.7, 1.0, 0.46), vec3(0.36, 0.82, 0.36), grown) * (0.72 + 0.28 * speck) : soiled(vec3(0.62, 0.42, 0.28), at) * 0.75;
    if (bush && grown > 0.3 && speck > 0.9) color = vec3(0.82, 0.42, 0.3);
  } else if (look == ${Look.camote}) {
    // Vines that creep over the ridges until no earth is left between them, some of them purple.
    float grown = smoothstep(0.02, 0.45, tone);
    bool vine = ridge || speck < 1.3 * grown - 0.2;
    glyph = vine ? (grain < 0.36 ? '~' : grain < 0.66 ? ',' : grain < 0.84 ? 's' : '&') : grain < 0.4 ? '.' : ' ';
    color = vine ? mix(vec3(0.46, 0.9, 0.42), vec3(0.28, 0.74, 0.4), plot) * (0.7 + 0.3 * speck) : soiled(vec3(0.6, 0.42, 0.29), at) * 0.75;
    if (vine && grain > 0.92) color = vec3(0.68, 0.42, 0.72);
  } else if (look == ${Look.abaca} || look == ${Look.coconut}) {
    bool palm = look == ${Look.coconut};
    vec2 to_;
    bool leaf;
    float own_, sway = 0.5 * wave * sin(u_time * 2.2 + 9.0 * plot);
    float out_ = palm
      ? crownAt(inside + 60.0, ${crownOf('coconut')}, sway, max(cell.x, cell.y), to_, leaf, own_)
      : crownAt(inside + 60.0, ${crownOf('abaca')}, sway, max(cell.x, cell.y), to_, leaf, own_);
    to_ = along * to_.x + away * to_.y;
    if (max(cell.x, cell.y) > (palm ? 3.2 : 1.6)) {
      // From farther off a crown is a character or two.
      glyph = grain < 0.5 ? '*' : grain < 0.8 ? '%' : '"';
      color = (palm ? vec3(0.34, 0.6, 0.26) : vec3(0.42, 0.78, 0.3)) * (0.6 + 0.4 * speck);
    } else if (out_ < 1.0 && leaf) {
      bool heart = out_ < 0.1 || all(lessThanEqual(abs(to_), 0.5 * cell));
      glyph = heart ? (palm ? 'o' : '@') : stroke(to_, cell, '-', '|');
      color = palm
        ? (heart ? vec3(0.8, 0.6, 0.3) : mix(vec3(0.44, 0.76, 0.3), vec3(0.8, 0.98, 0.46), out_ * out_))
        : mix(vec3(0.38, 0.84, 0.34), vec3(0.72, 1.0, 0.48), out_);
      color *= 0.76 + 0.24 * own_;
    } else {
      // Weeds and fallen leaves in the shade between them.
      glyph = grain < 0.34 ? ',' : grain < 0.5 ? '.' : grain < 0.56 ? '~' : ' ';
      color = grain < 0.34 ? vec3(0.26, 0.42, 0.2) : soiled(vec3(0.44, 0.33, 0.2), at);
    }
  } else if (look == ${Look.burnt}) {
    // Ash, black and gray, with bits of straw that the fire left; and then shoots off the old roots,
    // a row at a time from one side.
    float rows = max(1.0, floor((to.y - from.y) / wide.y)), up = tone * 1.25 * rows - float(row_.y);
    bool shoot = up > 0.0 && ((row_.x + row_.y) & 1) == 0 && speck < 0.42 + 0.1 * up;
    glyph = shoot ? (up > 0.45 * rows ? (grain < 0.5 ? '"' : grain < 0.86 ? ''' : 'v') : up > 0.15 * rows ? (grain < 0.5 ? '"' : ''') : grain < 0.7 ? ''' : ',')
      : grain < 0.05 ? '~' : grain < 0.1 ? '-' : grain < 0.34 ? '%' : grain < 0.6 ? ':' : grain < 0.82 ? '#' : '.';
    color = shoot ? mix(vec3(0.66, 1.0, 0.42), vec3(0.42, 0.74, 0.32), min(1.0, up / rows)) * (0.8 + 0.2 * grain)
      : grain < 0.1 ? soiled(vec3(0.5, 0.37, 0.24), at) : speck > 0.9 ? vec3(0.5, 0.48, 0.49) : vec3(0.21, 0.19, 0.2) * (0.6 + 0.7 * speck);
  } else if (look == ${Look.beds}) {
    // Strips along the water, each of one vegetable and at a time of its own; the farther up, the more
    // of them go together, as one is less than a character then.
    vec2 spot = turned_ ? (p - from).yx : p - from, room = turned_ ? (to - from).yx : to - from;
    float across_ = thick(lies.away, cell), bed = 2.6;
    for (int i = 0; i < 3; i++) if (bed < 1.7 * across_) bed *= 2.0;
    float strip = floor(spot.y / bed), into = spot.y - strip * bed;
    uint h2 = cellHash(ivec2(strip * bed / 2.6, texel.x * 131 + texel.y));
    int crop = int((h2 & 255u) % 6u);
    float age = fract(tone + float(h2 >> 8u & 255u) / 255.0), along_ = spot.x / room.x;
    if ((h2 >> 16u & 1u) == 0u) along_ = 1.0 - along_;
    bool rung = (int(floor(spot.x / thick(lies.along, cell))) & 1) == 0;
    // Dug over, sown from one end, up, ready, and picked from that end again.
    float grown = smoothstep(0.16, 0.6, age);
    bool sown = age > 0.08 + 0.08 * along_, picked = age > 0.84 + 0.14 * along_;
    if (into < 0.17 * bed + 0.001 && into < across_ * 1.05) { glyph = grain < 0.4 ? '.' : ' '; color = soiled(vec3(0.6, 0.45, 0.3), at) * 0.8; }
    else if (!sown || picked) {
      glyph = picked && age < 0.98 && speck < 0.3 ? ',' : grain < 0.6 ? stroke(lies.along, cell, '=', '|') : grain < 0.8 ? '-' : '.';
      color = (picked ? vec3(0.62, 0.5, 0.32) : soiled(vec3(0.52, 0.33, 0.21), at)) * (0.72 + 0.28 * speck);
    } else if (grown < 0.2) { glyph = rung ? (speck < 0.6 ? ''' : ',') : grain < 0.3 ? '.' : ' '; color = rung ? vec3(0.62, 1.0, 0.42) : soiled(vec3(0.52, 0.36, 0.24), at); }
    else {
      // Pechay, water spinach, beans on their poles, tomatoes, eggplant, and chayote over its frame.
      bool gap = grown < 0.7 && !rung && grain < 0.5;
      glyph = gap ? '.' : crop == 0 ? (rung ? '@' : '*') : crop == 1 ? (grain < 0.5 ? '~' : 's') : crop == 2 ? (rung ? 'X' : '/')
        : crop == 3 ? '%' : crop == 4 ? (grain < 0.5 ? '&' : '%') : (rung ? '#' : '%');
      color = crop == 0 ? vec3(0.74, 1.0, 0.42) : crop == 1 ? vec3(0.24, 0.78, 0.42) : crop == 2 ? vec3(0.56, 0.86, 0.26)
        : crop == 3 ? vec3(0.34, 0.68, 0.24) : crop == 4 ? vec3(0.32, 0.62, 0.46) : vec3(0.5, 0.92, 0.5);
      color = (gap ? soiled(vec3(0.5, 0.35, 0.24), at) : color) * (0.74 + 0.26 * speck);
      bool ripe = age > 0.62 && speck > 0.76;
      if (ripe && crop == 3) { glyph = 'o'; color = vec3(1.0, 0.36, 0.22); }
      if (ripe && crop == 4) { glyph = '6'; color = vec3(0.7, 0.4, 0.86); }
    }
  } else if (look == ${Look.grazed} || grass) {
    // Knee high, in tufts, and with seed heads that the wind goes through; eaten, it is short and pale.
    float straw = clamp(1.3 * u_dry + 0.3 * (speck - 0.5), 0.0, 0.8);
    // Hooves have worn it down to the earth in places, which grow as it dries.
    float worn = strips ? 0.0 : 0.75 * skyNoise(meters, ${WORN.cells[0]}, ${WORN.purpose}u) + 0.25 * skyNoise(meters, ${WORN.cells[1]}, ${WORN.purpose}u);
    if (worn > ${float(WORN.from)} - ${float(WORN.dry)} * u_dry) {
      glyph = grain < 0.4 ? '.' : grain < 0.62 ? ':' : grain < 0.76 ? '-' : grain < 0.82 ? ',' : ' ';
      color = soiled(vec3(0.84, 0.43, 0.22), at) * (0.72 + 0.28 * speck);
    } else if (grass) {
      glyph = grain < 0.34 ? '"' : grain < 0.52 ? ';' : grain < 0.68 ? 'v' : grain < 0.86 ? ''' : ',';
      if (wave > 0.4) glyph = grain < 0.6 ? over : '~';
      color = mix(vec3(0.34, 0.76, 0.3), vec3(0.76, 0.7, 0.34), straw) * (0.68 + 0.32 * speck);
      color = mix(color, vec3(0.88, 0.96, 0.6), 0.5 * wave);
    } else {
      bool dung = (h >> 16u & 255u) < 3u;
      glyph = dung ? 'o' : grain < 0.4 ? '.' : grain < 0.62 ? ',' : grain < 0.7 ? ''' : ' ';
      color = dung ? vec3(0.42, 0.3, 0.18) : mix(vec3(0.72, 0.84, 0.46), vec3(0.86, 0.76, 0.48), straw) * (0.66 + 0.3 * speck);
    }
  } else if (tall) {
    // Corn stands in rows with earth between them until its leaves meet; cane closes over them.
${rowsGlsl}    vec3 leaf = cane ? mix(vec3(0.6, 0.95, 0.42), vec3(0.42, 0.78, 0.4), grown) : mix(vec3(0.5, 1.0, 0.4), vec3(0.22, 0.82, 0.34), grown);
    if (!top || !plant) {
      // Between the rows.
      glyph = grown > 0.7 ? (grain < 0.5 ? (cane ? '|' : '/') : ',') : grain < 0.35 ? '.' : ' ';
      color = grown > 0.7 ? leaf * 0.5 : soiled(vec3(0.66, 0.45, 0.28), at) * 0.7;
    } else {
      glyph = grown < 0.18 ? ''' : grown < 0.4 ? '"' : cane ? (grain < 0.4 ? '/' : grain < 0.8 ? '|' : '\\') : grain < 0.45 ? 'x' : grain < 0.8 ? '*' : 'X';
      color = leaf * (0.78 + 0.22 * speck);
    }
    if (old && top) {
      if (cane) {
        // Many kinds hardly flower, so not every plot has plumes.
        if (plot > 0.4 && speck < 0.42) { glyph = grain < 0.5 ? '*' : '"'; color = vec3(0.92, 0.9, 0.86); }
      } else {
        color = mix(vec3(0.5, 0.82, 0.32), vec3(0.94, 0.74, 0.36), smoothstep(0.2, 0.8, tone + 0.2 * (speck - 0.5)));
        if (speck < 0.35) { glyph = '+'; color = vec3(1.0, 0.88, 0.5); }
      }
    }
    if (wave > 0.55 && top && grown > 0.4) glyph = over;
    color = mix(color, vec3(0.86, 1.0, 0.7), 0.5 * wave * grown);
  } else {
    // Standing rice from above: up close the blades of a plant go out to every side, two rows of
    // strokes to each; from farther off a plant is a character. Ripe, the heads hang between them.
    bool gold = look == ${Look.gold};
    int over_ = here.x + ((here.y & 2) == 0 ? 2 : 0), part = over_ & 3;
    // No plant is quite like the next one.
    float own_ = close ? float(cellHash(ivec2(over_ >> 2, here.y >> 1)) & 255u) / 255.0 : speck;
    bool top = close ? part != 3 : ((here.x + here.y) & 1) == 0;
    if (!close) glyph = top ? (grain < (gold ? 0.45 : 0.4 * tone) ? '*' : '"') : gold ? (grain < 0.5 ? ';' : ':') : tone > 0.5 && grain < 0.4 ? ''' : grain < 0.4 ? ',' : '.';
    else if (!top || speck < 0.16) glyph = gold ? (even ? ';' : ':') : speck < 0.4 ? '.' : ' ';
    else glyph = part == 1 ? (own_ < (gold ? 0.6 : 0.25) ? '*' : '|') : (part == 0) == even ? '\\' : '/';
    vec3 deep, tip;
    if (gold) {
      deep = mix(vec3(0.88, 0.82, 0.26), vec3(1.0, 0.74, 0.22), smoothstep(0.0, 0.4, tone + 0.2 * (plot - 0.5)));
      tip = vec3(1.0, 0.96, 0.66);
    } else {
      float age = clamp(tone + 0.12 * (plot - 0.5), 0.0, 1.0);
      deep = mix(mix(vec3(0.52, 0.92, 0.32), vec3(0.2, 0.74, 0.26), smoothstep(0.0, 0.45, age)), vec3(0.56, 0.8, 0.24), smoothstep(0.6, 1.0, age));
      tip = vec3(0.84, 1.0, 0.6);
    }
    color = deep * (top ? 0.7 + 0.3 * own_ : 0.55);
    // It bends, and shows its pale side, where a wave goes over.
    if (wave > 0.3 && glyph != ' ') glyph = wave > 0.75 + 0.4 * grain ? '~' : top ? over : glyph;
    color = mix(color, tip, 0.85 * wave * (top ? 1.0 : 0.7));
  }

  // Of a long strip the earth shows wherever nothing else does: it is a brown one until the crop closes.
  if (strips && glyph == ' ' && grain < 0.9) { glyph = speck < 0.6 ? '.' : ':'; color = soiled(vec3(0.62, 0.44, 0.29), at) * (0.62 + 0.3 * speck); }
  // No two strips side by side are the same green or brown: from bluish to yellow, and from purple to sand.
  if (strips) {
    bool earth = look == ${Look.dry} || look == ${Look.mud} || look == ${Look.ridges} || look == ${Look.stalks};
    color *= mix(earth ? vec3(0.8, 0.66, 0.78) : vec3(0.72, 0.78, 0.8), vec3(1.34, 1.14, 0.82), plot);
  }

  color *= nightOf(look, tone, lampOn(light));

  if (${dikesNear}) {
${dikesGlsl}    if (path || side || bank || shelf || seam || rim) {
      bool cross_ = (path || bank) && (side || shelf), only = rim && !path && !side && !bank && !shelf && !seam;
      bool broad = path || side || seam || rim;
      bool grassy = grain < (broad ? 0.4 : 0.22);
      vec2 runs = seam ? vec2(-lies.across.y, lies.across.x) : path || bank ? away : along;
      glyph = cross_ || only ? ':' : stroke(runs, cell, broad ? '=' : '-', '|');
      // Grass on it, but where it runs at a slant only by its color: tufts would break its few strokes up.
      if (grassy && glyph != '/' && glyph != '\\') glyph = speck < 0.5 ? '"' : ',';
      color = grassy ? vec3(0.5, 0.72, 0.32) : (broad ? vec3(0.78, 0.64, 0.42) : vec3(0.62, 0.52, 0.34)) * (0.8 + 0.2 * speck);
      // Against a bright sky in the water a dike is dark.
      if (wet) color *= 1.0 - 0.45 * u_dusk;
    }
  }
  // A hedge stands over the dike it is planted on.
  int leaf_;
  vec3 tint;
  if (lies.seam > 1.5 && hedgeAt(lies, bytes(patch_ + ivec2(${HEDGE_TEXEL}, 0)).rg, cell, grain, speck, leaf_, tint)) { glyph = leaf_; color = tint * nightOf(${HEDGE_KIND}, 1.0, lampOn(light)); }
  if (behind > -1.0 && u_heat > 0.0) {
    // Tongues of flame along the front, higher here and lower there, and embers in the ash behind it.
    // Each character has a beat of its own, and turns from one brightness to the next without a jump.
    float beat = u_time * ${float(FLAMES.rate)} + 7.0 * grain, turn = fract(beat);
    int nth = int(mod(floor(beat), 4096.0));
    uvec2 dice = uvec2(cellHash(here + ivec2(nth * 311, 0)), cellHash(here + ivec2((nth + 1) % 4096 * 311, 0)));
    vec2 heights = vec2(dice & 255u) / 255.0;
    float lick = mix(heights.x, heights.y, turn * turn * (3.0 - 2.0 * turn));
    float along_ = skyNoise(meters + vec2(0.35 * u_time, 0.0), 2340, 0x5a77u);
    float deep_ = max(${float(FLAMES.deep)} * (0.45 + 1.1 * along_), ${float(FLAMES.characters)} * wide.x) * (0.75 + 0.5 * lick) * min(1.0, 0.3 + u_heat);
    float into2 = behind / deep_;
    float lives = smoothstep(0.0, 0.25, u_heat + 0.35 * along_ - 0.3 * speck);
    if (behind > 0.0 && into2 < 1.0 && lives > 0.0) {
      uint which = dice.x >> 8u & 7u;
      bool core = into2 < 0.55 && along_ + 0.25 * lick > 0.42;
      glyph = core ? (which < 3u ? '*' : which < 5u ? '&' : which < 7u ? '%' : '#') : which < 3u ? '^' : which < 5u ? '*' : which < 7u ? '(' : ''';
      color = core ? mix(vec3(1.0, 0.76, 0.22), vec3(1.0, 0.97, 0.62), lick) : mix(vec3(0.97, 0.41, 0.07), vec3(1.0, 0.62, 0.14), lick);
      // It has its own light.
      color *= mix(0.55, 1.0, u_heat);
      put(glyph, color, seen);
      return;
    }
    float glows = u_heat * exp(-behind / ${float(FLAMES.embers / 3)});
    if (behind > 0.0 && speck < 0.75 * glows) {
      glyph = grain < 0.4 ? '.' : grain < 0.7 ? ':' : grain < 0.85 ? '*' : ',';
      color = mix(vec3(0.6, 0.1, 0.03), vec3(1.0, 0.44, 0.08), min(1.0, glows * (0.5 + lick)));
      put(glyph, color, seen);
      return;
    }
  }
  // Half of the moon's own light, as the crops around them have it (shaders/drawings/trees.ts).
  color = mix(color, moonlit(color, lightOf(seen.rgb)), 0.5);
  put(glyph, min(color * light, vec3(1.0)), seen);
}
`);
