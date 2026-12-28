/**
 * Open country from straight above (grounds/open/): a large field as it looks that day, from bare
 * furrows to grass that stands high and bends in waves as the wind goes over it; a dirt track; and the
 * bed of a gully, dry or with brown water that runs down it. A field turns from one look into the next
 * as a ragged front that goes from one end of it to the other.
 */
import { MOST_BENDS, OPEN_LOOKS, type OpenLook } from '@atlas/shared';
import { SHADOW } from '../../glyphs/select';
import { Look } from '../../fields/farms';
import { CUTS } from '../../grounds/open/harvest';
import { BENDS, tallGlsl } from '../../fields/stand/heights';
import { nightGlsl } from '../../fields/night';
import { gustGlsl } from '../../life/gusts';
import { strawGlsl } from '../../life/year';
import { letters } from '../drawings';
import { soilGlsl } from '../drawings/soil';
import { float } from '../float';
import { HIGH, tiltGlsl } from '../tilt';
import { stripsGlsl } from './lanes';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as openVertex } from './sheet';

/** What a sheet shows. */
export const Shows = { field: 0, track: 1, gully: 2 } as const;
export const OPEN_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, which is while streets are drawn as strips, and single plants. */
  far: 13,
  plants: 1.1,
  /** How far apart furrows and rows are up close, m: twice as far each time there is no room for them. */
  apart: 0.8,
  /** From how much ground a character covers on, m, the trees of a gully are drawn here: its two rows are too narrow for the cells. */
  crowns: 2.6,
  /** How ragged the front is by which a field turns, as a share of its length. */
  ragged: 0.3,
  /** How fast the water runs down a gully, m/s, and how long its waves are, m. */
  runs: 1.6,
  wave: 5,
  /** How much brighter its colors are in full sun. */
  sunny: 1.2,
} as const;
/**
 * The waves in high grass: how many lattice cells there are round the sky's wrap, some 14 m each, how
 * far to either side the samples lie that make a crest long, m, and between how much ground to a
 * character they fade, m.
 */
const WAVES = { cells: 585, side: 9, purpose: 0x6b2d, calm: [6, 12] } as const;
/** The earth where the pack does not say what color it has. */
const RED = [0.66, 0.33, 0.21] as const;
/** So far beside a track its sheet goes on, m, for a map on which it is narrower than a character. */
export const ROOM = 8;
/** Between the rows of corn: a share of how high those are. */
const BETWEEN = 0.12;
/** Its weeds go round a field this far in, m: nothing of the crop stands there. */
const EDGE = 'edge.r < 1.2 + 1.8 * other';
const is = (...looks: OpenLook[]) =>
  looks.map((look) => `look == ${OPEN_LOOKS.indexOf(look)}`).join(' || ');

/** What the farms call it (fields/farms.ts) if it stands, for how high it does: any crop but corn as rice. */
export const FARMED: Readonly<Partial<Record<OpenLook, Look>>> = { corn: Look.corn, tassels: Look.tassels, crop: Look.green, golden: Look.gold }; // prettier-ignore

/** Where harvesters have been, the edge that they turn on first (grounds/open/harvest.ts). */
const cutGlsl = /* glsl */ `${stripsGlsl(CUTS)}uniform float u_dirs[3];       // which way its harvester goes there
bool isCut(float u, float v, float edge) {
  if (edge < ${float(CUTS.headland)}) return true;
  for (int i = 0; i < 3; i++) {
    float k = stripIn(i, v);
    if (holds(i, k)) return doneOn(i, k, u, u_dirs[i]);
  }
  return true;
}
`;
/** What a field is like: for its characters, and for how high they stand (`openTallFragment`). */
const fieldGlsl = /* glsl */ `${sheetGlsl}${gustGlsl}
uniform vec2 u_middle;         // the middle of the field on the ground, m
uniform vec2 u_along;          // a meter along its rows
uniform float u_reach;         // how far it goes on from there, that way, m
uniform vec3 u_look;           // what it was like before, what it turns into, and how much of it has
uniform vec2 u_aged;           // 0-1: how far along it was, and is, in that
uniform float u_cut;           // whether harvesters are at it: then it turns as far as they have cut it
${cutGlsl}// How high a wave stands over a place, 0-1: noise the wind carries along, drawn out across its way.
float waveAt(vec2 meters) {
  vec2 side = vec2(-u_windDir.y, u_windDir.x) * ${float(WAVES.side)}, from = meters - u_gustOffset;
  float sum = skyNoise(from, ${WAVES.cells}, ${WAVES.purpose}u) + skyNoise(from + side, ${WAVES.cells}, ${WAVES.purpose}u) + skyNoise(from - side, ${WAVES.cells}, ${WAVES.purpose}u);
  return smoothstep(0.5, 0.7, sum / 3.0);
}
`;
/** At the start of `main`, after `litGlsl`: which of its looks is there, on which line of the field. */
const lookGlsl = /* glsl */ `  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  vec2 off = on - u_middle, across = vec2(-u_along.y, u_along.x);
  float u = dot(off, u_along), v = dot(off, across);
  // Broad patches, where the ground holds more water or a crop does better.
  float patchy = 0.6 * skyNoise(meters, 409, 0x2f51u) + 0.4 * skyNoise(meters, 1170, 0x113bu);
  float front = 0.5 + 0.5 * u / u_reach + ${float(OPEN_LOOK.ragged)} * (patchy - 0.5) + 0.04 * (speck - 0.5);
  int look = int(u_cut > 0.5 ? (isCut(u, v, edge.r) ? u_look.y : u_look.x) : front < u_look.z * ${float(1 + 2 * OPEN_LOOK.ragged)} - ${float(OPEN_LOOK.ragged)} || u_look.z >= 1.0 ? u_look.y : u_look.x);
  // As many meters across the rows as a character takes: each line of them is one of the field.
  vec2 cells = u_box / u_perMeter;
  float thick = max(abs(across.x) * cells.x, abs(across.y) * cells.y);
  float along = floor(u / max(abs(u_along.x) * cells.x, abs(u_along.y) * cells.y));
  float gap = ${float(OPEN_LOOK.apart)} * exp2(max(0.0, ceil(log2(1.9 * thick / ${float(OPEN_LOOK.apart)}))));
  int line = stroke((mod(v, gap) - 0.5 * gap) * u_perMeter, across);
  bool row = line >= 0;
  float aged = look == int(u_look.y) ? u_aged.y : u_aged.x;
  bool corn = ${is('corn', 'tassels')}, crop = ${is('crop', 'golden')};
  // Corn stands in rows with earth between them until its leaves meet, when it is waist high.
  bool top = row || abs(mod(v, gap) / gap - 0.5) < 0.04 + 1.1 * aged || other < 0.8 * aged || !(${is('corn')});
  // And between those of any other crop there is a gap, for whoever is close enough.
  bool gaps = crop && !row && wide < 2.0;
`;

/** All that is green gives way to the wind, the higher the more. */
const waveGlsl = /* glsl */ `    vec2 press = pressAt(mid, meters);
    float wave = min(length(press), 1.0), near = 1.0 - smoothstep(${WAVES.calm.map(float).join(', ')}, wide);
    if (u_wind > 0.0 && near > 0.0) wave = max(waveAt(meters) * min(1.25 * u_wind, 1.0) * near, wave);
    // Corn is stiffer than grass.
    wave = clamp(wave + (speck - 0.5) * 0.25 * wave, 0.0, 1.0) * (corn ? 0.65 : 1.0);
`;

export const openFragment =
  letters(/* glsl */ `${fieldGlsl}${soilGlsl}${strawGlsl}${nightGlsl('open')}
uniform float u_shows;         // a field, a track or a gully
uniform float u_half;          // half the width of a track, or of a gully with its trees, m
uniform float u_bed;           // half the width of its bed, m
uniform float u_runs;          // 0-1: how full a gully runs
uniform vec3 u_bends[${MOST_BENDS}];   // the corners of a gully, m, and how far down it each is
uniform float u_bent;          // how many of them it has
uniform float u_wet;           // 0-1: how wet the earth is
uniform float u_time;
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
// The character of a line that runs that way.
int lies(vec2 way, int flat_, int up) {
  vec2 cells = abs(way) / u_box;
  if (cells.y < 0.42 * cells.x) return flat_;
  if (cells.x < 0.42 * cells.y) return up;
  return way.x * way.y < 0.0 ? '/' : '\\';
}
void main() {
${startGlsl}  int shows = int(u_shows);
  uint edgy = cellHash(site() + 311);
  // A track that is narrower than a character is one all the same.
  float room = 0.0;
  if (shows == ${Shows.track}) {
    vec2 to = abs(inward(on, 0)) * u_box;
    room = min(${float(ROOM)}, max(0.0, 0.5 * max(to.x, to.y) / u_perMeter - u_half));
  }
  if (edge.r < (shows == ${Shows.field} ? 1.4 : 0.5) * diceOf(edgy, 8) - room) discard;
${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  vec3 soil = u_soils[1].r > 0.0 ? u_soils[1] : vec3(${RED.map(float).join(', ')});
  soil /= max(soil.r, 0.01);
  vec3 pale = mix(soil, vec3(1.0, 0.88, 0.68), 0.62);
  float damp = 1.0 - 0.38 * u_wet;
  int glyph;
  vec3 hue;
  float gain = 8.0;
  if (shows == ${Shows.gully}) {
    // Which piece of it this is by, how far down that is, and which way it goes there.
    float near = 1e9, far = 0.0;
    vec2 way = vec2(1.0, 0.0);
    for (int i = 1; i < ${MOST_BENDS}; i++) {
      if (float(i) >= u_bent) break;
      vec2 from = u_bends[i - 1].xy, line = u_bends[i].xy - from;
      float t = clamp(dot(on - from, line) / dot(line, line), 0.0, 1.0), away = distance(on, from + t * line);
      if (away < near) { near = away; far = mix(u_bends[i - 1].z, u_bends[i].z, t); way = normalize(line); }
    }
    bool crowns = wide > ${float(OPEN_LOOK.crowns)};
    if (!crowns && near > u_bed + 0.5) discard;
    // It fills from its middle, and where it is narrower than a character it is one all the same.
    float room = 0.5 * max(u_box.x, u_box.y) / u_perMeter;
    if (u_runs > 0.03 && near < u_bed * sqrt(u_runs) + 0.3 * room) {
      float wave = fract((far - ${float(OPEN_LOOK.runs)} * u_time) / ${float(OPEN_LOOK.wave)} + 0.35 * speck);
      bool crest = wave > 0.72;
      glyph = crest ? '~' : wave > 0.36 ? lies(way, '=', '|') : lies(way, '-', ':');
      hue = crest ? vec3(1.0, 0.86, 0.62) : vec3(0.78, 0.52, 0.3);
      put(glyph, mix(quiet(hue, crest ? 11.0 : 9.0), hue * (crest ? 1.0 : 0.86), sun) * tone, seen);
      return;
    }
    if (crowns) {
      glyph = dice < 0.55 ? '%' : dice < 0.85 ? '&' : '"';
      hue = mix(vec3(0.1, 0.42, 0.24), vec3(0.2, 0.6, 0.28), speck);
      put(glyph, mix(quiet(hue, 7.0), hue, sun) * tone, seen);
      return;
    }
    glyph = dice < 0.16 ? 'o' : dice < 0.5 ? ':' : dice < 0.8 ? '.' : ' ';
    hue = soil * (dice < 0.16 ? 0.8 : 0.55);
    put(glyph, mix(quiet(hue, 7.0), hue, sun) * tone * damp, seen);
    return;
  }
  if (shows == ${Shows.track}) {
    // Two ruts, and what grows between them where nobody drives: from afar a pale line.
    vec2 way = inward(on, 0);
    float off = abs(u_half - edge.r - 0.9);
    bool rut = wide < 1.0 && off < 0.5 * max(0.7, u_box.x / u_perMeter), weed = !rut && edge.r > u_half - 0.6 && wide < 1.0 && dice < 0.3;
    glyph = weed ? ',' : rut || (wide > 1.6 && dice < 0.55) ? lies(vec2(-way.y, way.x), '=', '|') : dice < (wide > 1.6 ? 0.85 : 0.5) ? ':' : dice < 0.85 ? '.' : ''';
    hue = weed ? vec3(0.42, 0.6, 0.26) : pale * (rut ? 0.78 : 1.0);
    if (wide > 1.6) { hue = mix(hue, vec3(1.0, 0.92, 0.76), 0.5); gain = 13.0; }
    put(glyph, mix(quiet(hue, gain), hue * ${float(OPEN_LOOK.sunny)}, sun) * tone * damp, seen);
    return;
  }
${lookGlsl}  float stain = 0.84 + 0.32 * patchy, dries = 0.0, dark = 1.0;
  if (${EDGE} && !(${is('pale')})) {
    // Nobody mows its edge, which tells it from the field beside it.
    glyph = dice < 0.45 ? '"' : dice < 0.8 ? ',' : ';';
    hue = vec3(0.24, 0.42, 0.17);
    gain = 6.5;
    dries = 0.7;
  } else if (${is('plowed')}) {
    glyph = row ? line : dice < 0.26 ? '%' : dice < 0.5 ? ':' : dice < 0.66 ? ',' : ' ';
    hue = soil * vec3(1.0, 0.74, 0.68) * (row ? 1.0 : 0.62) * damp;
  } else if (${is('harrowed')}) {
    glyph = row && dice < 0.5 ? line : dice < 0.62 ? ':' : dice < 0.86 ? ';' : '~';
    hue = mix(soil, vec3(1.0, 0.7, 0.44), 0.45) * (row ? 1.0 : 0.8) * damp;
  } else if (${is('sprouts')}) {
    bool plant = row && (wide > ${float(OPEN_LOOK.plants)} ? other < 0.62 : mod(along, 3.0) < 2.0);
    glyph = plant ? (dice < 0.4 ? '"' : dice < 0.7 ? 'v' : ''') : row ? line : dice < 0.24 ? ':' : dice < 0.5 ? '.' : ' ';
    hue = plant ? mix(vec3(0.42, 0.82, 0.28), vec3(0.66, 0.86, 0.36), speck) : soil * 0.62 * damp;
  } else if (${is('straw')}) {
    // What was cut stands in short stalks, and some of it lies about.
    glyph = row ? (dice < 0.7 ? '|' : ''') : dice < 0.2 ? '/' : dice < 0.4 ? '\\' : dice < 0.7 ? '-' : dice < 0.9 ? '.' : ' ';
    hue = mix(vec3(0.86, 0.7, 0.4), vec3(0.66, 0.5, 0.28), row ? 0.0 : 0.3 + 0.7 * speck) * mix(1.0, damp, 0.6);
    gain = 5.5;
  } else if (${is('pale')}) {
    glyph = dice < 0.4 ? ':' : dice < 0.8 ? '.' : dice < 0.9 ? ''' : ' ';
    hue = pale * damp;
  } else {
${waveGlsl}    dark = nightOf(look, aged, lampOn(6.2 * light));
    vec2 bent = length(press) > 0.05 ? press : u_windDir;
    if (${is('lush', 'ripe')}) {
      // Blades beside blades; where a wave goes through they lie over, and show their light side.
      int leans = lies(bent, '~', '|');
      glyph = wave > 0.72 ? leans : wave > 0.36 ? (dice < 0.6 ? (bent.x < 0.0 ? '\\' : '/') : 'w') : dice < 0.3 ? 'W' : dice < 0.55 ? 'w' : dice < 0.75 ? 'v' : dice < 0.9 ? '|' : '"';
      hue = mix(vec3(0.22, 0.78, 0.16), vec3(0.4, 0.95, 0.22), 0.3 + 0.5 * speck);
      if (${is('ripe')}) hue = mix(hue, vec3(0.93, 0.82, 0.3), smoothstep(0.38, 0.62, patchy) * (0.5 + 0.5 * other));
      hue = mix(hue * (0.92 - 0.14 * near), vec3(0.8, 1.0, 0.46), 0.75 * wave);
      gain = 9.0;
    } else if (corn) {
      // As a farm's (fields/shader.ts): leaves to every side, which yellow under their tassels as the ears dry.
      bool dry = ${is('tassels')};
      float grown = dry ? 1.0 : aged;
      vec3 leaf = mix(vec3(0.5, 1.0, 0.4), vec3(0.22, 0.82, 0.34), grown);
      if (!top) {
        glyph = grown > 0.2 ? (dice < 0.5 ? '/' : ',') : dice < 0.35 ? '.' : ' ';
        hue = grown > 0.2 ? leaf * 0.5 : soil * 0.5 * damp;
      } else {
        glyph = grown < 0.12 ? ''' : grown < 0.26 ? '"' : wave > 0.5 && other < 0.5 ? lies(bent, '~', '|') : dice < 0.45 ? 'x' : dice < 0.8 ? '*' : 'X';
        hue = leaf * (0.78 + 0.22 * speck);
        if (dry) {
          hue = mix(vec3(0.5, 0.82, 0.32), vec3(0.94, 0.74, 0.36), smoothstep(0.2, 0.8, aged + 0.2 * (speck - 0.5)));
          if (other < 0.35) { glyph = '+'; hue = vec3(1.0, 0.88, 0.5); }
        }
        hue = mix(hue, vec3(0.86, 1.0, 0.7), 0.5 * wave * grown);
      }
      gain = 9.0;
    } else if (crop) {
      // Green, and then gold, where the ears that lie over catch the light.
      bool gold = ${is('golden')};
      glyph = gaps ? (dice < 0.4 ? ':' : dice < 0.7 ? ''' : gold ? 'v' : ' ') : wave > 0.6 ? lies(bent, '~', '|') : dice < 0.4 ? 'Y' : dice < 0.7 ? 'v' : '"';
      hue = gold ? mix(mix(vec3(0.88, 0.62, 0.2), vec3(1.0, 0.78, 0.3), speck), vec3(0.62, 0.72, 0.28), 0.5 * smoothstep(0.62, 0.78, patchy)) : mix(vec3(0.2, 0.6, 0.24), vec3(0.34, 0.74, 0.28), speck);
      hue = gaps ? (gold ? vec3(0.66, 0.48, 0.17) : vec3(0.2, 0.36, 0.14)) : mix(hue, gold ? vec3(1.0, 0.93, 0.62) : vec3(0.56, 0.86, 0.44), 0.7 * wave);
      dries = gold ? 0.0 : 0.1;
      if (gold) gain = 7.0;
    } else {
      // Short, where cattle have been at it, with a tuft here and there that they leave. In the dry
      // months it is brown but for where the ground still holds some water.
      bool dry = ${is('dry')};
      float green = dry ? smoothstep(0.56, 0.68, patchy) * (0.35 + 0.65 * other) : 1.0;
      bool tuft = other < 0.07 + 0.2 * smoothstep(0.55, 0.7, patchy);
      glyph = tuft ? (dice < 0.5 ? '"' : 'w') : dice < 0.4 ? ',' : dice < 0.65 ? ';' : dice < 0.85 ? '.' : ''';
      // From afar there is more than one blade to a character.
      if (wide > 1.6) glyph = dice < 0.25 ? '"' : dice < 0.5 ? ';' : dice < 0.75 ? ',' : dry ? '~' : 'v';
      hue = tuft ? vec3(0.34, 0.66, 0.22) : mix(vec3(0.4, 0.66, 0.26), vec3(0.6, 0.78, 0.36), 0.5 * speck + 0.5 * wave);
      hue = mix(tuft ? vec3(0.62, 0.48, 0.24) : mix(vec3(0.7, 0.52, 0.3), vec3(0.88, 0.72, 0.44), 0.6 * speck + 0.4 * wave), hue, green);
      gain = wide > 1.6 ? 8.5 : 7.0;
      dries = dry ? 0.0 : 0.8;
    }
  }
  vec3 ink = strawed(mix(quiet(hue, gain) * dark, hue * ${float(OPEN_LOOK.sunny)}, sun) * tone * stain, dries * u_straw);
  put(glyph, ink, seen);
}
`);

/** How high each character of a field stands, for a map that leans, as fields/stand/shader.ts `tallFragment` has it for the farms. */
export const openTallFragment = letters(/* glsl */ `${fieldGlsl}${tiltGlsl}${tallGlsl}
void main() {
${startGlsl}${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
${lookGlsl}  int stands = ${Object.entries(FARMED)
  .map(([look, farmed]) => `${is(look as OpenLook)} ? ${farmed} : `)
  .join('')}-1;
  if (stands < 0 || ${EDGE}) discard;
${waveGlsl}  float high = tallOf(stands, aged) * (top && !gaps ? 1.0 : ${float(BETWEEN)}) * (1.0 - (crop ? ${float(BENDS.rice)} : ${float(BENDS.tall)}) * wave);
  o_pick = vec4(floor(raisedOf(high) * ${HIGH}.0 + 0.5), stands, floor(wave * 255.0), floor(aged * 127.0)) / 255.0;
}
`);
