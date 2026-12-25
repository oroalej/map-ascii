/**
 * The paddies, a character each (drawings.ts): what a plot is covered with, how far its work has got,
 * the dikes between them, and the waves the wind sends through standing rice.
 */
import { classId } from '../classes';
import { FITS } from '../characters';
import { gustGlsl } from '../life/gusts';
import { skyNoiseGlsl } from '../life/sky';
import { float } from '../shaders/float';
import { drawingGlsl, letters } from '../shaders/drawings';
import { soilGlsl } from '../shaders/drawings/soil';
import { cellHashGlsl } from '../shaders/hash';
import { Front, frontGlsl } from './fronts';
import { Look } from './farms';
import { LAND } from './land';
import { mirrorGlsl } from './mirror';
import { PATCH } from './plots';

/** Half the width of a dike, m: between two plots, and between two farms, where people walk. */
export const DIKES = { plot: 0.3, farm: 0.75 } as const;
/** From how much ground to a character, m, there are only patches, without their dikes. */
const PATCHWORK = 2.9;
/**
 * The waves the wind sends through rice: lattice cells round the sky's wrap, some 10 m each, and how
 * far to either side the samples lie that make a crest long, m.
 */
const WAVES = { cells: 819, side: 7, samples: 2, purpose: 0x51ce } as const;
/** Between how much ground to a character, m, the waves fade: farther off they are too few characters long. */
const CALM = [3.5, 7] as const;
const TURN = float((2 * Math.PI) / LAND.swell);

export const paddyFragment = letters(/* glsl */ `${drawingGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_time;
uniform float u_rain;
uniform sampler2D u_plots;
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
${mirrorGlsl}
${frontGlsl}
${soilGlsl}ivec4 bytes(ivec2 at) { return ivec4(texelFetch(u_plots, at, 0) * 255.0 + 0.5); }
// How high a wave stands over a place, 0-1: noise the wind carries along, drawn out across its way.
float waveAt(vec2 meters) {
  vec2 side = vec2(-u_windDir.y, u_windDir.x) * ${float(WAVES.side)};
  float sum = 0.0;
  for (int i = -${WAVES.samples}; i <= ${WAVES.samples}; i++)
    sum += skyNoise(meters - u_gustOffset + side * float(i), ${WAVES.cells}, ${WAVES.purpose}u);
  return smoothstep(0.52, 0.68, sum / ${float(2 * WAVES.samples + 1)});
}
void main() {
  vec2 at = middle();
  if (classAt(at) != ${classId('farmland')}) discard;
  vec4 seen = sceneAt(at, log2(u_box.x));
  if (sparked(seen)) discard;
  vec2 meters = u_meterOrigin + (at + u_shift) / u_cell * u_meterStep;
  // Which block and farm it is on, and where in the farm: along it, and across.
  vec2 land = meters + ${float(LAND.sway)} * sin(meters.yx * ${TURN} + vec2(${LAND.phase.map(float).join(', ')}));
  vec2 block = floor(land / ${float(LAND.block)});
  vec2 p = land - block * ${float(LAND.block)};
  ivec2 patch_ = ((ivec2(block) + ${LAND.around}) % ${LAND.around}) * ivec2(${PATCH.cols}, ${PATCH.rows});
  ivec4 cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, 0));
  bool turned = cut.a > 127;
  // How much ground a character covers that way, m.
  vec2 wide = u_box / u_perMeter;
  if (turned) { p = p.yx; wide = wide.yx; }
  int half_ = p.y < ${float(LAND.deep)} ? 0 : 1;
  p.y -= float(half_) * ${float(LAND.deep)};
  cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2));
  float border = float(cut.b) * 0.5;
  int row = p.y < border ? 0 : 1;
  if (row == 1) cut = bytes(patch_ + ivec2(${3 * PATCH.plot}, half_ * 2 + 1));
  vec2 cuts = vec2(cut.rg) * 0.5;
  int col = p.x < cuts.x ? 0 : p.x < cuts.y ? 1 : 2;
  vec2 from = vec2(col == 0 ? 0.0 : col == 1 ? cuts.x : cuts.y, row == 0 ? 0.0 : border);
  vec2 to = vec2(col == 0 ? cuts.x : col == 1 ? cuts.y : ${float(LAND.block)}, row == 0 ? border : ${float(LAND.deep)});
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
  bool close = u_box.x < ${float(FITS.crops)} * u_perMeter;

  float rough = (work.g & 3) == ${Front.flow} ? 2.0 * skyNoise(meters, 1024, 77u) - 1.0 : 0.0;
  bool done = worked(p - from, to - from, work.g & 3, bvec2(work.g & 4, work.g & 8), float(work.g >> 4),
    float(work.b * 256 + work.a) / 65535.0, grain, rough);
  int look = done ? work.r >> 4 : work.r & 15;

  bool rice = look >= ${Look.seedlings} && look <= ${Look.gold};
  bool wet = look == ${Look.water} || look == ${Look.seedlings};
  bool tall = look == ${Look.corn} || look == ${Look.tassels} || look == ${Look.cane} || look == ${Look.plumes};
  vec2 press = vec2(0.0);
  float wave = 0.0;
  if (rice || wet || tall) {
    press = pressAt(at, meters);
    wave = min(length(press), 1.0);
    float near = 1.0 - smoothstep(${CALM.map(float).join(', ')}, max(wide.x, wide.y));
    if (u_wind > 0.0 && near > 0.0 && !wet) wave = max(waveAt(meters) * min(1.25 * u_wind, 1.0) * near, wave);
    // A stalk here and there is ahead of the others.
    wave = clamp(wave + (speck - 0.5) * 0.25 * wave, 0.0, 1.0);
  }
  // As the wind turns through north or south they come round one after another.
  int over = (abs(press.x) > 0.0 ? press.x : u_windDir.x + 0.3 * (grain - 0.5)) < 0.0 ? '\\' : '/';

  // How far from the plot's middle it is, and how large that is, as the map lies.
  vec2 off = p - 0.5 * (from + to), span = to - from;
  if (turned) { off = off.yx; span = span.yx; }

  int glyph = ' ';
  vec3 color = vec3(0.0);
  if (look == ${Look.dry}) {
    bool weed = grain < 0.16 + 0.22 * tone;
    glyph = weed ? (speck < 0.45 ? ',' : speck < 0.8 ? '"' : ''') : grain < 0.5 ? '.' : grain < 0.6 ? '-' : ' ';
    color = weed ? vec3(0.56, 0.66, 0.3) : soiled(vec3(0.62, 0.47, 0.3), at) * (0.7 + 0.3 * speck);
  } else if (wet) {
    // The sky in it (mirror.ts), which has a light of its own.
    vec2 lean = ${float((LAND.sway * 2 * Math.PI) / LAND.swell)} * cos(meters.yx * ${TURN} + vec2(${LAND.phase.map(float).join(', ')}));
    glyph = mirrored(meters, off, span, lean, texel, u_box / u_perMeter, press, color);
    color /= light;
    // Each time the drops come from so far down that nobody sees the same ones move over.
    if (u_rain > 0.1 && float(cellHash(here + ivec2(0, int(u_time * 3.0) * 509)) & 255u) / 255.0 < 0.1 * u_rain) { glyph = 'o'; color = vec3(0.7, 0.85, 0.95); }
    if (look == ${Look.seedlings}) {
      // Planted by hand, in lines: a dot for each, thicker as they take.
      bool hill = close ? (here.x % 3 + 3) % 3 == 0 : (here.x & 1) == 0;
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
    bool ridge = turned ? (here.x & 1) == 0 : even;
    glyph = turned ? (ridge ? '|' : grain < 0.25 ? ':' : ' ') : ridge ? (grain < 0.8 ? '=' : '-') : grain < 0.25 ? '.' : ' ';
    color = ridge ? soiled(vec3(0.5, 0.31, 0.19), at) * (0.8 + 0.35 * speck) : vec3(0.3, 0.33, 0.36);
  } else if (look == ${Look.stubble}) {
    // Cut short, in the lines it was planted in; it bleaches, and at last some green comes up.
    bool hill = even && (here.x & 1) == 0;
    glyph = hill ? (grain < 0.7 ? ':' : ''') : grain < 0.28 ? '.' : grain < 0.34 ? '-' : ' ';
    color = mix(vec3(0.92, 0.76, 0.42), vec3(0.62, 0.54, 0.38), tone) * (0.7 + 0.3 * speck);
    if (tone > 0.6 && speck < (tone - 0.6) * 0.8) { glyph = ','; color = vec3(0.5, 0.78, 0.34); }
  } else if (look == ${Look.ridges} || look == ${Look.stalks}) {
    // Tilled in ridges, dry; and the same with what is left of the corn standing on them.
    bool ridge = turned ? (here.x & 1) == 0 : even;
    glyph = !ridge ? (grain < 0.3 ? '.' : ' ') : turned ? '|' : grain < 0.75 ? '-' : '=';
    color = soiled(vec3(0.7, 0.45, 0.28), at) * (ridge ? 0.7 + 0.3 * speck : 0.6);
    if (look == ${Look.stalks} && ridge && ((turned ? here.y : here.x) & 1) == 0) {
      glyph = grain < 0.55 ? 'x' : grain < 0.8 ? '/' : '.';
      color = vec3(0.86, 0.72, 0.42) * (0.7 + 0.3 * speck);
    }
  } else if (look == ${Look.trash}) {
    // The leaves of the cane, stripped where it stood.
    glyph = grain < 0.28 ? '~' : grain < 0.5 ? '-' : grain < 0.66 ? '_' : grain < 0.76 ? '/' : grain < 0.86 ? '\\' : ' ';
    color = mix(vec3(0.86, 0.76, 0.5), vec3(0.6, 0.5, 0.34), tone) * (0.65 + 0.35 * speck);
  } else if (tall) {
    // Corn stands in rows with earth between them until its leaves meet; cane closes over them.
    bool cane = look == ${Look.cane} || look == ${Look.plumes}, old = look == ${Look.tassels} || look == ${Look.plumes};
    float size = old ? 1.0 : tone;
    int along = turned ? here.y : here.x, across_ = turned ? here.x : here.y;
    bool top = close ? (across_ % 3 + 3) % 3 != 2 : (across_ & 1) == 0;
    bool plant = cane ? grain < 0.35 + 0.9 * size : ((along + across_) & 1) == 0 || size > 0.55;
    vec3 leaf = cane ? mix(vec3(0.6, 0.95, 0.42), vec3(0.42, 0.78, 0.4), size) : mix(vec3(0.5, 1.0, 0.4), vec3(0.22, 0.82, 0.34), size);
    if (!top || !plant) {
      // Between the rows.
      glyph = size > 0.7 ? (grain < 0.5 ? (cane ? '|' : '/') : ',') : grain < 0.35 ? '.' : ' ';
      color = size > 0.7 ? leaf * 0.5 : soiled(vec3(0.66, 0.45, 0.28), at) * 0.7;
    } else {
      glyph = size < 0.18 ? ''' : size < 0.4 ? '"' : cane ? (grain < 0.4 ? '/' : grain < 0.8 ? '|' : '\\') : grain < 0.45 ? 'x' : grain < 0.8 ? '*' : 'X';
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
    if (wave > 0.55 && top && size > 0.4) glyph = over;
    color = mix(color, vec3(0.86, 1.0, 0.7), 0.5 * wave * size);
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

  if (max(wide.x, wide.y) < ${float(PATCHWORK * 1.65)}) {
    // A dike is at least a character wide, and always just one from farther off.
    vec2 reach_ = 0.5 * wide;
    float ends = min(p.x, ${float(LAND.block)} - p.x), sides = min(p.y, ${float(LAND.deep)} - p.y);
    bool path = ends < max(${float(DIKES.farm)}, reach_.x), side = sides < max(${float(DIKES.farm)}, reach_.y);
    bool bank = min(abs(p.x - cuts.x), abs(p.x - cuts.y)) < max(${float(DIKES.plot)}, reach_.x);
    bool shelf = abs(p.y - border) < max(${float(DIKES.plot)}, reach_.y);
    bool rim = false;
    for (int i = 0; i < 4; i++)
      rim = rim || classAt(at + vec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5) * u_box) != ${classId('farmland')};
    if (path || side || bank || shelf || rim) {
      bool upright = (path || bank) != turned && !(rim && !path && !bank), cross_ = (path || bank) && (side || shelf);
      bool broad = path || side || rim;
      bool grassy = grain < (broad ? 0.4 : 0.22);
      glyph = grassy ? (speck < 0.5 ? '"' : ',') : cross_ || (rim && !path && !side && !bank && !shelf) ? ':' : upright ? '|' : broad ? '=' : '-';
      color = grassy ? vec3(0.5, 0.72, 0.32) : (broad ? vec3(0.78, 0.64, 0.42) : vec3(0.62, 0.52, 0.34)) * (0.8 + 0.2 * speck);
      // Against a bright sky in the water a dike is dark.
      if (wet) color *= 1.0 - 0.45 * u_dusk;
    }
  }
  // Half of the moon's own light, as the crops around them have it (shaders/drawings/trees.ts).
  color = mix(color, moonlit(color, lightOf(seen.rgb)), 0.5);
  put(glyph, min(color * light, vec3(1.0)), seen);
}
`);
