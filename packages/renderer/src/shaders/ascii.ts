/**
 * The map as characters (ascii.ts). Everything the other passes draw is only what the characters are
 * chosen from: this layer reads that scene cell by cell, and what reaches the screen is one character
 * to a cell on near-black, nothing under it. Two programs:
 *
 * - `pickFragment` draws one texel a cell. Where the scene is even, the ground's own characters say
 *   what it is, from thin to dense as it gets lighter. Where an edge runs through the cell, the
 *   character whose own shape is nearest to it draws that edge.
 * - `asciiFragment` prints them.
 *
 * While it rains, `dropsFragment` first works out what of the rain is in each character.
 */
import { BAND, FAR, LINES, RAMPS, Stuff } from '../characters';
import { classId, MAX_CLASSES } from '../classes';
import { LABEL_BOX } from '../labels';
import { SCENE } from '../scene';
import { SUB } from '../glyphs/select';
import { LIGHTNING } from '../life/lightning';
import { LampState } from '../life/lights';
import { moonlitGlsl } from '../life/moon';
import { patchGlsl } from '../life/patches';
import { muddyGlsl, siltGlsl } from '../life/river-look';
import { dropsGlsl, leaningDropsGlsl, SHEET, type Drops } from '../life/drops';
import { FRONT, frontGlsl } from '../life/rain-front';
import { HOLDS_BEAM, seenGlsl } from '../life/light-sources';
import { SPLASHES } from '../life/splashes';
import { skyNoiseGlsl } from '../life/sky';
import { woodsGlsl } from '../life/woods';
import { strawGlsl, TURN } from '../life/year';
import { bandGlsl } from './band';
import { float } from './float';
import { cellHashGlsl } from './hash';
import { inkedGlsl } from './inked';

/** Any of these draws an edge. */
export const SHAPES = [...' .\'`,:;-_~^"!|/\\()<>=+*7LJTYVXodbqpP80B&%$#@'];
/** Printable ASCII, as the atlas holds it: the shapes first, so the shader counts along. */
export const LETTERS = [
  ...new Set([...SHAPES, ...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i))]),
];
/**
 * What rushing water is drawn with, once more: over these no drop of the rain is seen (`overRainGlsl`),
 * or a storm would hide the very water that it stirs up. The atlas has them after all the others.
 */
const OVER_RAIN = [...' ~-=_|/\\*o()\'":.%@#&,+'];
/** All that the atlas holds, and the print counts along. */
export const PRINTED = [...LETTERS, ...OVER_RAIN];
const LONGEST = Math.max(...RAMPS.map((ramp) => ramp.length));

/** The flashlight's round: how bright its rim gets, character by character inward, and the rest of it. */
const BEAM = {
  rim: [0.35, 0.6, 0.75],
  around: 0.85,
  /** So much of the way out from its middle it is brightest. */
  middle: 0.55,
  /** By so many characters its rim runs in and out. */
  uneven: 1.4,
  /** What is this bright by itself starts to shine, and does. */
  shines: [0.45, 0.85],
  /** The lower, the more it shows of what is dark. */
  lift: 0.16,
  /** The color of the light, and how much of a color it takes over in its middle. */
  tint: [1, 0.92, 0.7],
  tints: 0.55,
  /**
   * Eyes that are used to it see less of the night around it: how much of a color is gone just outside
   * of its rim. So many times as far out as the rim it is all there again.
   */
  dark: 0.5,
  clears: 3.2,
  /** What is about this bright keeps it: lamps, lit windows and signals. */
  lamps: [0.8, 0.98],
  /**
   * What each of the thinnest characters is in the light. As anywhere on the map, what is brighter has
   * the heavier ones: by its colors alone nobody finds the light on a night with a moon.
   */
  heavier: {
    ' ': ':',
    '.': '+',
    ',': 'v',
    "'": '"',
    '`': '"',
    ':': '*',
    ';': 'x',
    '"': 'w',
    v: 'W',
  },
} as const;

/** Rain in the light of a lamp by night, where it sparkles. */
const GLINT = {
  /** How much a streetlight's pool and a headlight's beam count, and from how much on it does. */
  pool: 1.1,
  beam: 1.4,
  from: 0.4,
  color: [0.94, 0.98, 1],
  /** One in four drops in it is one of these. */
  sparks: ['*', '+', "'"],
  among: 12,
} as const;

/**
 * One character for another, `glyph` for any but these. Written out, not looked up in a constant array:
 * a graphics card may copy the whole of such an array for every pixel, whether it is asked or not.
 */
const swapped = (pairs: readonly (readonly [from: number, to: number])[]) =>
  [...pairs.map(([from, to]) => `glyph == ${from} ? ${to} : `), 'glyph'].join('');

/** What each character is in the light. */
const HEAVIER = PRINTED.flatMap((letter, i) => {
  const to = (BEAM.heavier as Partial<Record<string, string>>)[letter];
  return to ? [[i, LETTERS.indexOf(to)] as const] : [];
});

/** What is brighter than so many times a faint drop is seen instead of it: by day, and in the dark. */
const OUTSHINES = [0.85, 0.4] as const;
/**
 * No drop, however near, hides the outline of a street or a roof (`LINES`) that is this bright, nor
 * anything as bright as the second: a stroke of the rain looks just like a piece of an outline, and
 * streets with pieces missing can't be followed. Not so with `-`, which is also what roofs and water
 * are full of. Only what sparkles in a lamp's light goes over them.
 */
const KEEPS = { lines: 0.36, any: 0.66 } as const;
/**
 * From afar, where few drops are seen, a hard rain is a veil over the city: so much of the colors goes,
 * and of the light, and what it leaves is slate. The brighter something is, from the first to the last
 * of `clear`, the less: main streets, the river and whoever drives stay what one finds the way by.
 */
const VEIL = { gray: 0.75, dim: 0.2, tint: [0.78, 1, 1.24], clear: [0.35, 0.75] } as const;

/** `overRain(glyph)`: the same character, but one that no drop of the rain hides, if there is one. */
export const overRainGlsl = /* glsl */ `
int overRain(int glyph) {
  return ${swapped(OVER_RAIN.map((letter, i) => [LETTERS.indexOf(letter), LETTERS.length + i]))};
}
`;

/** What `dropsGlsl` asks for of the drops themselves; the rest is where they fall. */
export const dropUniforms = ({ turn, step, splash, long, along, far, ...look }: Drops) => ({
  u_drop: [turn, step, splash, long],
  u_dropWay: [...along, far],
  u_dropGlyphs: [look.stroke, look.lands, look.taps].map((letter) => LETTERS.indexOf(letter)),
  u_nearDrops: look.near,
});

/** And `leaningDropsGlsl`. */
export const leaningUniforms = ({ leans }: Drops) => ({
  u_eye: leans ? [...leans.middle, leans.each] : [0, 0, 0],
  u_blown: leans?.blown ?? [0, 0],
  u_slants: [...'-\\|/'].map((letter) => LETTERS.indexOf(letter)),
  u_dots: !!leans?.falls,
});

const ints = (list: readonly number[]) => `int[${list.length}](${list.join(', ')})`;

/** The trees along the creeks, darker than any other green. */
const CREEK_GREEN = [0.16, 0.78, 0.4] as const;
/** How large a field is taken to be from afar, m. */
const FIELD = [130, 90] as const;

export const pickFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_scene;
uniform sampler2D u_shapes;    // each character's ink in the six parts of its box
uniform sampler2D u_subClass;
uniform vec2 u_size;           // the scene, in its own px
uniform vec2 u_box;            // a character's box, device px
uniform vec2 u_offset;         // how far into the first one the screen's corner is
uniform ivec2 u_base;          // which one on the ground that is
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_far;           // 0-1: how far houses and lanes have shrunk to a character or two
uniform float u_wide;          // 0-1: how far lanes have shrunk to less than one
uniform float u_day;           // 0 at night to 1 by day
uniform bool u_creeks;         // the city has bands of trees along its creeks
uniform bool u_lined;          // streets are lines of their own (drawings/streets.ts)
uniform bool u_focus;          // the legend has something in focus: the scene is opaque only there
uniform vec3 u_accent;
uniform int u_stuff[${MAX_CLASSES}];
uniform vec3 u_tone[${RAMPS.length}]; // each stuff's gain, gamma, and how colorful it is
uniform vec4 u_tint[${RAMPS.length}]; // the color each stuff leans to, and how far
uniform float u_awake[${MAX_CLASSES}]; // how bright a class's roofs are, by who is up (drawings/roofs.ts)
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
uniform float u_weeds;         // 0-1: how late the weeds on open ground may dry and be straw by now
uniform vec4 u_riverTone;      // what some of a river's water leans to at this time of the year, and how much
out vec4 o_pick;               // color, and which character
${cellHashGlsl}${moonlitGlsl}${skyNoiseGlsl}${strawGlsl}${patchGlsl}${woodsGlsl}${siltGlsl}${muddyGlsl}${bandGlsl}// Streets and lanes run into each other without a line between them.
int ground(int stuff) { return stuff == ${Stuff.lane} ? ${Stuff.road} : stuff; }
vec4 cellAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  ivec2 subs = textureSize(u_subClass, 0) - 1;
  return texelFetch(u_subClass, clamp(ivec2(sub), ivec2(0), subs), 0);
}
int classAt(vec2 at) { return int(cellAt(at).r * 255.0 + 0.5); }
int stuffAt(vec2 at) { return u_stuff[classAt(at)]; }
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec2 corner = vec2(slot) * u_box - u_offset;
  float lod = max(log2(u_box.x * 0.5 / ${SCENE}.0) - 0.3, 0.0);
  float part[6];
  vec3 sum = vec3(0.0);
  float weight = 0.0, low = 9.0, high = 0.0, mean = 0.0, veil = 1.0, held = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 at = corner + (vec2(i & 1, i >> 1) + 0.5) * u_box / vec2(2.0, 3.0);
    vec4 seen = textureLod(u_scene, vec2(at.x / ${SCENE}.0, u_size.y - at.y / ${SCENE}.0) / u_size, lod);
    vec3 color = seen.rgb;
    veil = min(veil, seen.a);
    held = max(held, seen.a);
    float light = max(dot(color, vec3(0.32, 0.55, 0.13)), 0.7 * max(color.r, max(color.g, color.b)));
    part[i] = light;
    low = min(low, light);
    high = max(high, light);
    mean += light / 6.0;
    float w = light * light + 0.001;
    sum += color * w;
    weight += w;
  }
  vec2 mid = corner + 0.5 * u_box;
  vec2 own_ = cellAt(mid).rg;
  int stuff = u_stuff[int(own_.r * 255.0 + 0.5)];
  // From afar a street is thinner than a character: one that crosses the box anywhere has it. So are
  // the trees along a creek, which tell it from here: they have what is open ground otherwise.
  bool open = stuff == ${Stuff.earth} || stuff == ${Stuff.grass} || stuff == ${Stuff.crop};
  int was = stuff;
  vec2 creek = vec2(0.0);
  if (u_far > ${FAR.from} && (!u_lined || (u_creeks && open)))
    for (int i = 0; i < 6; i++) {
      vec2 there = cellAt(corner + (vec2(i & 1, i >> 1) + 0.5) * u_box / vec2(2.0, 3.0)).rg;
      int class_ = int(there.r * 255.0 + 0.5), found = u_stuff[class_];
      if (there.g > 0.5 && class_ == ${classId('trees')}) creek = there;
      if (u_lined) continue;
      if (found == ${Stuff.road} || (found == ${Stuff.lane} && stuff != ${Stuff.road} && u_wide < 0.5)) stuff = found;
    }
  if (open && stuff == was && creek.r > 0.0) { own_ = creek; stuff = ${Stuff.tree}; }
  // Farther still, a character is a whole block: its houses, not the lanes between them.
  if (stuff == ${Stuff.lane} && u_wide >= 0.5) stuff = ${Stuff.roof};
  ivec2 site = (u_base + slot) & 4095;
  uint hash = cellHash(site);
  bool river = inBand(u_subClass, corner, float(hash >> 24u) / 255.0);
  if (river) stuff = ${Stuff.water};
  // Dry grass, in its patches. Of the weeds on open ground only the dry ones show from here, and none
  // where it is no more than a gap between houses.
  int cls = int(own_.r * 255.0 + 0.5);
  bool wood = stuff == ${Stuff.tree} && cls == ${classId('trees')}, band = wood && own_.g > 0.5, lawn = stuff == ${Stuff.grass} && u_straw > 0.0, weeds = stuff == ${Stuff.earth} && cls == 0 && u_weeds > 0.0;
  float stands = 1.0, thick = 1.0;
  if (lawn || weeds || wood) {
    vec2 x = vec2(2.0 * u_box.x, 0.0), y = vec2(0.0, 1.3 * u_box.y);
    ivec4 beside = ivec4(stuffAt(mid + x), stuffAt(mid - x), stuffAt(mid + y), stuffAt(mid - y));
    vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
    if (wood) {
      // Its trees stand dense and thin, and are fewer at its edge.
      ivec4 out_ = ivec4(notEqual(beside, ivec4(${Stuff.tree})));
      thick = woodsAt(meters);
      stands = band ? 1.0 : woodsStand(thick);
      if (!band && float(hash >> 8u & 255u) / 255.0 < 0.18 * float(out_.x + out_.y + out_.z + out_.w)) stands *= 0.3;
    }
    float late = lawn || weeds ? driesAt(meters) : 1.0, own = 0.1 + 0.8 * float(hash >> 16u & 255u) / 255.0;
    // Water keeps its banks green.
    float dries = driesHow(cls) * (any(equal(beside, ivec4(${Stuff.water}))) ? 0.5 : 1.0);
    weeds = weeds && beside == ivec4(${Stuff.earth}) && late + ${float(TURN)} * own < u_weeds;
    if (weeds || (lawn && strawOf(late, dries) > own)) stuff = ${Stuff.straw};
  }
  bool narrow = stuff == ${Stuff.lane};
  int here = ground(stuff);
  // Which way out of this stuff is, for the lines round roads and roofs.
  vec2 out_ = vec2(0.0), across = vec2(0.0);
  bool outlined = here == ${Stuff.road} || here == ${Stuff.roof} || (here == ${Stuff.water} && !river);
  if (outlined)
    for (int i = 0; i < 12; i++) {
      float turn = float(i) * 0.5235988;
      vec2 way = vec2(cos(turn), sin(turn));
      if (ground(stuffAt(mid + way * u_box.x * 1.15)) != here) {
        out_ += way;
        across += vec2(way.x * way.x - way.y * way.y, 2.0 * way.x * way.y);
      }
    }
  vec3 tone = u_tone[stuff];
  vec3 color = sum / weight;
  float die = float(hash & 255u) / 255.0;
  float light = pow(clamp(mean * tone.x, 0.0, 1.0), tone.y);
  // From afar the main streets, the water and the colors of the roofs carry the picture.
  if (here == ${Stuff.roof}) light = mix(light, 0.3 + 0.55 * light, u_far);
  if (here == ${Stuff.earth}) light *= 1.0 - 0.2 * u_far;
  if (here == ${Stuff.grass} || here == ${Stuff.tree}) light = mix(light, max(light, 0.5), u_far);
  float afar = min(2.0 * u_far, 1.0);
  if (here == ${Stuff.crop}) {
    // Farther off than its plots are drawn (fields/), farmland is a patchwork, one field lighter than the next.
    vec2 field = floor((u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep) / vec2(${FIELD.map(float).join(', ')}));
    light = max(light, afar * (0.3 + 0.4 * float(cellHash(ivec2(field)) & 255u) / 255.0));
  }
  if (wood) light = max(light, (band ? 0.7 : 0.5) * afar);
  if (wood) light *= mix(0.4, 0.8, stands) + 0.4 * thick;
  if (here == ${Stuff.straw}) light = clamp(1.3 * light, 0.75 * u_far, 1.0);
  if (weeds) light *= 0.75;
  if (here == ${Stuff.water}) light = mix(light, max(light, river ? mix(${float(BAND.light[0])}, ${float(BAND.light[1])}, u_day) : 0.75), river ? 1.0 : u_far);
  if (here == ${Stuff.bed}) light = mix(light, max(light, 0.8), u_far);
  if (here == ${Stuff.road}) light = mix(light, max(light, narrow ? 0.55 : 0.95), u_far);
  int glyph = 0;
  float gap = (high - low) * tone.x;
  bool border = dot(out_, out_) > 1.0;
  // A lane as narrow as a character has its two sides at once: it is one line, between them.
  bool lane = here == ${Stuff.road} && !border && length(across) > 1.5;
  if (lane) {
    float turn = 0.5 * atan(across.y, across.x);
    out_ = 6.0 * vec2(cos(turn), sin(turn));
    border = true;
  }
  // Even ground keeps to its own characters; what stands on it is drawn by its shape.
  float even = u_far + (stuff == ${Stuff.roof} || stuff == ${Stuff.thing} ? 0.2 : stuff == ${Stuff.tree} ? 0.42 : 0.5);
  if (gap > even && !(border && stuff != ${Stuff.roof})) {
    // An edge: the character shaped the most like it, sharpened as the eye does.
    float best = 1e9;
    float top = min(high * tone.x * 1.1, 1.0);
    vec4 first = pow(vec4(part[0], part[1], part[2], part[3]) / max(high, 0.001), vec4(1.7));
    vec2 last = pow(vec2(part[4], part[5]) / max(high, 0.001), vec2(1.7));
    // The shapes come first among the letters.
    for (int i = 0; i < ${SHAPES.length}; i++) {
      vec4 a = texelFetch(u_shapes, ivec2(i, 0), 0) - top * first;
      vec2 b = texelFetch(u_shapes, ivec2(i, 1), 0).xy - top * last;
      float off = dot(a, a) + dot(b, b);
      if (off < best) { best = off; glyph = i; }
    }
    light = max(light, 0.75 * top);
  } else if (border && !(here == ${Stuff.roof} && u_far > 0.3)) {
    // Along the border: across the way out, by how a character's own stroke leans.
    float lean = abs(out_.x) / max(length(out_), 0.001);
    glyph = lean > 0.92 ? ${LETTERS.indexOf(LINES.upright)} : lean < 0.45 ? (out_.y > 0.0 ? ${LETTERS.indexOf(LINES.under)} : ${LETTERS.indexOf(LINES.over)}) : out_.x * out_.y > 0.0 ? ${LETTERS.indexOf(LINES.rising)} : ${LETTERS.indexOf(LINES.falling)};
    light = max(narrow ? light * (1.4 - u_far) : light * 1.4, 0.45 + (narrow ? -0.1 : 0.55) * u_far * float(here == ${Stuff.road}));
  } else {
    const int ramps[${RAMPS.length * LONGEST}] = ${ints(
      RAMPS.flatMap((ramp) =>
        Array.from({ length: LONGEST }, (_, i) =>
          LETTERS.indexOf(
            ramp[Math.min(ramp.length - 1, Math.floor((i * ramp.length) / LONGEST))]!,
          ),
        ),
      ),
    )};
    // Paving is laid, so its characters repeat; everything else is scattered.
    float grain = stuff == ${Stuff.paving} ? ((site.x % 4 == 0) != (site.y % 2 == 0) ? 0.8 : 0.2) : die;
    float level = light * ${LONGEST}.0 + (grain - 0.5) * (stuff == ${Stuff.straw} ? 5.0 : 1.6);
    if (here == ${Stuff.road} && u_far > ${FAR.from}) glyph = ${LETTERS.indexOf(FAR.road)};
    // A house is a block of its roof's color, all alike, so the streets show between them.
    else if (here == ${Stuff.roof} && u_far > ${FAR.from}) glyph = ${LETTERS.indexOf(FAR.roof)};
    else if (river) glyph = float(cellHash(ivec2((site.x + 2 * (site.y & 1)) / ${BAND.long}, site.y)) & 255u) < ${float(BAND.among * 255)} ? ${LETTERS.indexOf(BAND.moves)} : ${LETTERS.indexOf(BAND.still)};
    else glyph = ramps[stuff * ${LONGEST} + clamp(int(level), 0, ${LONGEST - 1})];
  }
  if (u_lined && here == ${Stuff.road}) glyph = ${LETTERS.indexOf(' ')};
  // The character's ink carries the light, so its color is as full as that light allows.
  float peak = max(color.r, max(color.g, color.b));
  vec3 hue = color / max(peak, 0.001);
  hue = clamp(mix(vec3(dot(hue, vec3(0.33))), hue, tone.z), 0.0, 1.0);
  vec4 tint = river ? vec4(${BAND.tint.map(float).join(', ')}, mix(${float(BAND.leans[0])}, ${float(BAND.leans[1])}, u_day)) : u_tint[stuff];
  if (river || (stuff == ${Stuff.water} && cellAt(mid).g > 0.5)) {
    vec2 mud = mudHere();
    if (mud.r > 0.0) tint = river && glyph == ${LETTERS.indexOf(BAND.moves)} ? vec4(${BAND.sky.map(float).join(', ')}, 0.9) : vec4(mudInk(mud), 0.95);
    else if (silty(site, river ? ${float(BAND.silt)} * u_riverTone.a : u_riverTone.a)) tint = vec4(u_riverTone.rgb, 0.85);
  }
  if (band) tint = vec4(${CREEK_GREEN.join(', ')}, 0.75 * afar);
  hue = mix(hue, tint.rgb, tint.a);
  // Only a firework's sparks leave the scene see-through, the less the more they have burnt out.
  if (u_focus) {
    if (held > 0.4) hue = u_accent;
    light = held > 0.4 ? max(light, 0.7) : light * 0.35;
  } else if (veil < 0.9) {
    glyph = veil < 0.45 ? ${LETTERS.indexOf('*')} : veil < 0.7 ? ${LETTERS.indexOf('+')} : ${LETTERS.indexOf('.')};
    light = 1.0;
  }
  vec3 ink = hue * mix(0.4 - 0.2 * u_far, 1.0, light);
  // On water the moon has its glints.
  if (!u_focus && veil >= 0.9 && here != ${Stuff.water}) ink = moonlit(ink, mean);
  // A roof has the light of who is up under it, or that of a lamp outside.
  if (veil >= 0.9 && here == ${Stuff.roof}) ink *= mix(u_awake[classAt(mid)], 1.0, smoothstep(0.25, 0.5, mean));
  o_pick = vec4(ink, float(glyph) / 255.0);
}
`;

/**
 * The rain in each character: how deep in a sheet it is (red), the letter of the drop in it after 0 for
 * none (green), how much lamps shine on that (blue), and how bright it is (alpha), or without one how
 * far it rains there at all. All four are the same all over a character, so they are worked out here
 * once, not in the print for each of its pixels.
 */
export const dropsFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 u_box;            // a character's box, device px, and where the first is, as for the picks
uniform vec2 u_offset;
uniform ivec2 u_base;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_time;
uniform vec2 u_shines;         // 0-1: how dark it is for lamps to show the rain, and how far the streetlights are on
uniform sampler2D u_lights;    // the cells' lights (life/lights.ts)
uniform sampler2D u_beams;     // how much headlights light each character (shaders/drawings/headlights.ts)
uniform float u_beamed;        // 1 while there are any
uniform sampler2D u_picks;     // the map's characters
out vec4 o_rain;
${cellHashGlsl}${skyNoiseGlsl}${dropsGlsl}${leaningDropsGlsl}${frontGlsl}${seenGlsl}
// How much lamps and headlights shine on what falls through this character, 0-1.
float shineAt(ivec2 slot) {
  vec2 cells = ((vec2(slot) + 0.5) * u_box - u_offset + u_shift) / u_cell;
  int lamp = int(texelFetch(u_lights, ivec2(cells), 0).g * 255.0 + 0.5) & 7;
  float pool = lamp == ${LampState.dead} ? 0.0 : textureLod(u_lights, cells / vec2(textureSize(u_lights, 0)), 0.0).r;
  vec3 beam = texelFetch(u_beams, slot, 0).rgb * u_beamed;
  return min(max(${float(GLINT.pool)} * pool * u_shines.y, ${float(GLINT.beam)} * seenOf(max(beam.r, max(beam.g, beam.b)) * ${float(HOLDS_BEAM)})), 1.0);
}
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  // Where its edge hasn't come yet it is dry, and right behind that only splashes are seen.
  float here = u_fronted.x > 0.0 ? clamp(behindFront((vec2(slot) + 0.5) * u_box - u_offset) / u_fronted.z - ${float(SPLASHES.before / FRONT.pours)}, 0.0, 1.0) : 1.0;
  float deep = here * sheetAt(slot), shine = 0.0, dense = here * (u_dense.x + u_dense.y * deep);
  int drop = u_eye.z > 0.0 ? leaningDropIn(slot, dense) : dropIn(slot, dense);
  // It is lost in water that rushes and foams.
  vec4 pick = texelFetch(u_picks, slot, 0);
  int under = int(pick.a * 255.0 + 0.5);
  if (under >= ${128 + LETTERS.length}) drop = -1;
  if (drop >= 0 && u_shines.x > 0.0) {
    // In the light of a lamp it sparkles.
    shine = u_shines.x * shineAt(slot);
    uint spark = cellHash(((u_base + slot) & 4095).yx) % ${GLINT.among}u;
    if (shine > ${float(GLINT.from)} && spark < 3u) drop = ${ints(GLINT.sparks.map((spark) => LETTERS.indexOf(spark)))}[spark];
  }
  // A faint one is lost before what is brighter; a blank has nothing to show.
  float bright = max(dropBright, shine);
  if (bright < 1.0 && (under & 127) != ${LETTERS.indexOf(' ')} && max(pick.r, max(pick.g, pick.b)) > bright * mix(${OUTSHINES.map(float).join(', ')}, u_shines.x)) drop = -1;
  int line = under & 127;
  if (shine <= ${float(GLINT.from)} && line != ${LETTERS.indexOf(' ')}) {
    bool outline = ${[LINES.upright, LINES.under, LINES.rising, LINES.falling].map((letter) => `line == ${LETTERS.indexOf(letter)}`).join(' || ')};
    if (max(pick.r, max(pick.g, pick.b)) > (outline ? ${float(KEEPS.lines)} : ${float(KEEPS.any)})) drop = -1;
  }
  o_rain = vec4(deep, float(drop + 1) / 255.0, shine, drop < 0 ? here : bright);
}
`;

/**
 * What lies over the map's characters: the names, the flashlight's light, and a storm's lightning. The print of the map and that of whoever glides over it (shaders/drawings/glide.ts) share
 * it.
 */
export const overGlsl = /* glsl */ `
uniform sampler2D u_overlay;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform sampler2D u_labels;
uniform int u_labelColumns;
uniform float u_dpr;
uniform ivec2 u_base;
uniform vec4 u_light;          // the flashlight (touch/flashlight.ts): its middle, how far it reaches, canvas px, and how strongly
uniform vec3 u_lightDay;       // what takes the night off a color
uniform float u_flash;         // 0-1: how bright lightning is (life/lightning.ts glowOf)
${cellHashGlsl}
// How much ink a character has in one of the px of its box. No division of whole numbers, which is slow.
float inkOf(int glyph, ivec2 px) {
  int row = int((float(glyph) + 0.5) / float(u_columns));
  return texelFetch(u_letters, ivec2(glyph - row * u_columns, row) * ivec2(u_box) + px, 0).r;
}
// A name's ink here, and how much of one there is: less while it comes in.
vec2 labelInk(vec2 at) {
  ivec2 cell = ivec2(floor(at / u_labelCell));
  vec4 over = texelFetch(u_overlay, cell, 0);
  int code = int(over.r * 255.0 + 0.5) + 256 * int(over.g * 255.0 + 0.5);
  if (code == 0) return vec2(0.0);
  uint index = uint(code - 1), columns = uint(u_labelColumns);
  ivec2 slot = ivec2(index % columns, index / columns) * ivec2(u_labelCell);
  return vec2(texelFetch(u_labels, slot + ivec2(at - vec2(cell) * u_labelCell), 0).r, 1.0) * (1.0 - over.b);
}
// The clear rim round a name, whose own ink is this much here.
float rimAt(vec2 on, float ink) {
  float rim = ink;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.7853982;
    rim = max(rim, labelInk(on + ${float(LABEL_BOX.rim)} * u_dpr * vec2(cos(angle), sin(angle))).x);
  }
  return rim;
}
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
// How much of the flashlight falls on a character of the ground, and on whoever is over it: in steps,
// the last ones along its rim a character wide each, and uneven, as every character is lit as a whole.
// Below 0 it is out of it, and so much darker.
float litAt(ivec2 slot) {
  if (u_light.w <= 0.0) return 0.0;
  float uneven = float(cellHash((u_base + slot) & 4095) & 255u) / 255.0 - 0.5;
  float away = length((vec2(slot) + 0.5) * u_box - u_offset - u_light.xy);
  float deep = (u_light.z - away) / u_box.x + ${float(BEAM.uneven)} * uneven;
  if (deep < 0.0) return -u_light.w * ${float(BEAM.dark)} * (1.0 - smoothstep(1.0, ${float(BEAM.clears)}, away / u_light.z));
  return u_light.w * (${BEAM.rim.map((lit, i) => `deep < ${float(i + 1)} ? ${float(lit)} : `).join('')}away < u_light.z * (${float(BEAM.middle)} + 0.15 * uneven) ? 1.0 : ${float(BEAM.around)});
}
// A color in that light: as by day, and all the brighter the darker it is. What shines by itself
// keeps its own.
vec3 relit(vec3 color, float lit) {
  float own = smoothstep(${float(BEAM.lamps[0])}, ${float(BEAM.lamps[1])}, peakOf(color));
  if (lit <= 0.0) return color * (1.0 + lit * (1.0 - own));
  vec3 day = color * mix(u_lightDay, vec3(1.0), smoothstep(${float(BEAM.shines[0])}, ${float(BEAM.shines[1])}, peakOf(color)));
  float peak = max(peakOf(day), 0.001);
  vec3 full = mix(day / peak, vec3(${BEAM.tint.map(float).join(', ')}), ${float(BEAM.tints)} * lit * lit * lit * (1.0 - own));
  return mix(color, full * pow(min(peak, 1.0), ${float(BEAM.lift)}), lit);
}
// What each character is in that light. Bare ground shows its grain; black is no ground: a gap, or kept
// clear round someone.
int heavier(int code, vec3 color, float lit) {
  if (lit <= 0.5 || peakOf(color) <= 0.0) return code;
  int glyph = code & 127;
  return (code & 128) | (${swapped(HEAVIER)});
}
// A character's color in lightning: a pale blue, the brighter the brighter it is itself, and only what
// is white, as a bolt and its light on the water, stays so. The paper and the names stay as they are, so the screen as a whole
// hardly brightens.
vec3 flashed(vec3 color) {
  float peak = peakOf(color), white = smoothstep(0.75, 1.0, min(color.r, min(color.g, color.b)));
  return mix(color, vec3(${LIGHTNING.color.map(float).join(', ')}) * mix(${float(LIGHTNING.ink)}, 1.0, peak), u_flash * (1.0 - white));
}
`;

export const asciiFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_picks;
uniform sampler2D u_scene;
uniform vec2 u_size;
uniform sampler2D u_letters;
uniform float u_height;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec3 u_paper;
uniform int u_columns;
uniform vec3 u_labelColor;
uniform sampler2D u_drops;     // the rain in each character
uniform bool u_rains;          // whether there is any
uniform vec3 u_rainColor;
uniform float u_veil;          // 0-1: how far the rain is a veil over the city
uniform float u_dark;          // 0-1: how much of the night it is
out vec4 o_color;
${overGlsl}${inkedGlsl}
// The pick's color at one of its strokes: as the scene there differs from the box as a whole.
vec3 stroked(vec3 picked, vec2 screen, vec2 middle) {
  vec2 all = u_size * ${SCENE}.0;
  vec3 near = textureLod(u_scene, vec2(screen.x, all.y - screen.y) / all, 0.0).rgb;
  vec3 whole = textureLod(u_scene, vec2(middle.x, all.y - middle.y) / all, 2.0).rgb;
  float light = max(peakOf(near), 0.02), mean = max(peakOf(whole), 0.02);
  vec3 tint = clamp(near / light / max(whole / mean, 0.05), 0.4, 2.5);
  return min(picked * tint * clamp(light / mean, 0.45, 1.6), vec3(1.0));
}
void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  ivec2 at = ivec2(floor(screen + u_offset)), slot = ivec2((vec2(at) + 0.5) / u_box);
  vec4 pick = texelFetch(u_picks, slot, 0);
  int glyph = int(pick.a * 255.0 + 0.5), drop = -1;
  float lit = litAt(slot);
  // Of a shadow that another light has thrown nothing is left in the beam: it is ground like that beside it.
  if (lit > 0.0 && inked(pick.rgb)) {
    pick.rgb = mix(pick.rgb, vec3(peakOf(pick.rgb)) * vec3(${BEAM.tint.map(float).join(', ')}), min(2.0 * lit, 1.0));
    int own = glyph & 127;
    if (lit > 0.5 && (own == ${LETTERS.indexOf('%')} || own == ${LETTERS.indexOf('&')})) glyph = (glyph & 128) | ${LETTERS.indexOf(':')};
  }
  glyph = heavier(glyph, pick.rgb, lit);
  bool drawn = glyph >= 128;
  if (drawn) glyph -= 128;
  vec4 rain = vec4(0.0);
  if (u_rains) {
    // Its drops come down in front of everything but those who glide: cleared for one of them, a drop
    // there would be a hole in the few characters they have.
    rain = texelFetch(u_drops, slot, 0);
    if (pick != vec4(0.0)) drop = int(rain.g * 255.0 + 0.5) - 1;
    if (drop >= 0) glyph = drop;
  }
  float ink = inkOf(glyph, at - slot * ivec2(u_box));
  vec2 on = screen + u_labelShift, label = labelInk(on);
  vec3 color = u_paper;
  // Most of a character's box is paper, whatever its color would be: only its strokes ask for that.
  if (ink > 0.0) {
    if (drop >= 0) {
      // In the dark it only shows where a lamp or a headlight shines on it.
      float shone = peakOf(textureLod(u_scene, vec2(screen.x, u_size.y * ${SCENE}.0 - screen.y) / (u_size * ${SCENE}.0), 4.0).rgb);
      color = u_rainColor * mix(1.0, clamp(0.2 + 3.0 * shone, 0.0, 1.0), u_dark) * rain.a;
      // In a flash they are paler than what is wet under them.
      color *= 1.0 - 0.6 * u_flash;
      color = relit(mix(color, vec3(${GLINT.color.map(float).join(', ')}), rain.b), lit);
    } else {
      color = relit(pick.rgb, lit);
      // The drawings' characters (drawings.ts) are one color each; the ground's strokes each take the
      // color of what is under them, so a character carries more than one.
      if (!drawn) color = mix(stroked(color, screen, (vec2(slot) + 0.5) * u_box - u_offset), color, 0.8 * max(lit, 0.0));
      // Less is seen through a sheet of the rain.
      color *= 1.0 - ${float(SHEET.dim)} * rain.r;
      float veil = u_veil * rain.a * (1.0 - clamp(lit, 0.0, 1.0)) * (1.0 - smoothstep(${VEIL.clear.map(float).join(', ')}, peakOf(pick.rgb)));
      if (u_rains) color = mix(color, dot(color, vec3(0.3, 0.55, 0.15)) * vec3(${VEIL.tint.map(float).join(', ')}), ${float(VEIL.gray)} * veil) * (1.0 - ${float(VEIL.dim)} * veil);
    }
    color = mix(u_paper, flashed(color), ink);
  }
  // A name dims the characters behind it, and keeps them off its own strokes.
  if (label.y > 0.0)
    color = mix(mix(color * mix(1.0, ${float(LABEL_BOX.dim)}, label.y), u_paper, rimAt(on, label.x)), u_labelColor, label.x);
  o_color = vec4(color, 1.0);
}
`;
