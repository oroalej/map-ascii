/**
 * The town from afar as blocks (drawings/blocks.ts), one fragment a character. Out there a character
 * is a house or two, and a town of single roofs in ten paints is confetti: nobody sees where a block
 * ends, a street runs or a church stands. So whatever is among houses becomes one even field of `#` in
 * a tone of its quarter, fuller where they stand close, and only the large roofs and those with a
 * class of their own keep their color. Streets, rivers and all that grows stay as they are.
 *
 * Nearer than that every roof has its own characters, and wears the quarter's tone the more the farther
 * off it is (`u_toned`), so that the paints come in one by one and none of it is confetti on the way.
 */
import { classId, roofClasses, type RenderClass } from '../../classes';
import { skyNoiseGlsl } from '../../life/sky';
import { CellState } from '../../picking';
import { SUB } from '../../glyphs/select';
import { asVec3, drawingGlsl, letter, letters } from '../drawings';
import { riverGlsl } from '../band';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { is, quarterAtGlsl } from './quarters';
import { idGlsl } from './roofs';

/** What a block is drawn by. */
export const BLOCK = {
  /** How far around a character houses are looked for, m, by turns. */
  around: [14, 24],
  /** From how much of what is there is roofs it is a block, and what it takes to be as full as any. */
  built: [0.17, 0.6],
  /** How bright the thinnest and the fullest is, and what lies between its houses. */
  light: [0.28, 0.6],
  between: 0.8,
  /** That of a house by itself, and how many others around it there are few to many. */
  lone: 0.75,
  few: [0.08, 0.35],
  /** From how many around it a small street in the country runs through an estate, and goes too. */
  crowded: 0.45,
  /** How much brighter one is that the visitor points at. */
  pointed: 1.6,
  /** How much brighter a roof is that keeps its color. */
  stands: 1.3,
  /** How much of its own paint a roof gives up for the tone, just before it is a block, and how bright the ground between is then. */
  toned: 0.88,
  bare: 0.55,
} as const;

/** The tone of each kind of quarter, calm enough for streets and large roofs to stand out from it. */
export const BLOCK_TONES = {
  center: [1, 0.8, 0.56],
  estate: [0.94, 0.62, 0.5],
  waterside: [0.86, 0.52, 0.3],
  town: [0.78, 0.68, 0.56],
  country: [0.68, 0.64, 0.56],
} as const;

const among = (names: readonly RenderClass[]) =>
  names.map((n) => `c == ${classId(n)}`).join(' || ');
/** Roofs that are known by their color. */
const CIVIC = [
  'building_religious',
  'building_school',
  'building_hospital',
  'building_market',
  'building_station',
] as const;
/** What lies between houses and is no more than a gap from so far: not a plaza, nor a lot. */
const GAPS = ['road_minor', 'path', 'furniture', 'barrier', 'entrance'] as const;

/** How much of what lies around a place is roofs, 0-1. Goes after drawingGlsl. */
export const housesAroundGlsl = /* glsl */ `bool roofed(int c) { return ${among(roofClasses)}; }
float housesAround(vec2 mid) {
  float near = 0.0;
  for (int i = 0; i < 12; i++) {
    float turn = float(i) * 0.5235988 + 0.3;
    if (roofed(classAt(mid + vec2(cos(turn), sin(turn)) * ((i & 1) == 0 ? ${BLOCK.around.map(float).join(' : ')}) * u_perMeter))) near += 1.0 / 12.0;
  }
  return near;
}
`;

export const blocksFragment = () =>
  letters(/* glsl */ `${drawingGlsl}
uniform sampler2D u_picks;     // the characters as they are
uniform sampler2D u_subId;
uniform sampler2D u_glyphs;
uniform float u_calm;          // 0-1: how far the houses are blocks
uniform float u_toned;         // 0-1: how far roofs that aren't wear the tone of their quarter
uniform float u_night;         // 0-1
uniform vec3 u_air;            // the color the hour gives everything, and how bright it is
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
${cellHashGlsl}${skyNoiseGlsl}${riverGlsl}${idGlsl}${quarterAtGlsl}${housesAroundGlsl}
const ivec2 SUBS = ivec2(${SUB.cols}, ${SUB.rows});
ivec2 subOf(vec2 at) {
  return clamp(ivec2((at + u_shift) / u_cell * vec2(SUBS)), ivec2(0), textureSize(u_subClass, 0) - 1);
}
void main() {
  vec2 mid = middle();
  vec4 seen = sceneAt(mid, 1.5);
  if (sparked(seen)) discard;
  ivec2 sub = subOf(mid);
  int c = classAt(mid);
  bool house = roofed(c), gap = c == 0 || ${among(GAPS)};
  if (!house && !gap) discard;
  // Whatever was picked, or is in focus, keeps the color of that.
  int state = int(texelFetch(u_glyphs, sub / SUBS, 0).b * 255.0 + 0.5) & 3;
  if (state > ${CellState.hover} || (house && u_focus && seen.a > 0.4)) discard;
  float own = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 is = texelFetch(u_subClass, subOf(mid + (vec2(i & 1, i >> 1) + 0.5 - vec2(1.0, 1.5)) * u_box / vec2(2.0, 3.0)), 0);
    int there = int(is.r * 255.0 + 0.5);
    // A river and the trees along a creek have every character that they reach (shaders/ascii.ts).
    if (ofRiver(is) || (gap && there == ${classId('trees')} && is.g > 0.5)) discard;
    if (roofed(there)) own += 1.0 / 6.0;
  }
  float near = housesAround(mid);
  float built = 0.35 * own + 0.65 * near;
  vec4 pick = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  int glyph = int(pick.a * 255.0 + 0.5) & 127;
  bool roof = glyph == '#';
  // The lamps in the rooms keep their own light.
  float toned = u_toned * (1.0 - u_night * smoothstep(0.5, 0.8, max(pick.r, max(pick.g, pick.b))));
  bool block = u_calm > 0.0 && (roof || float(cellHash(site() + ivec2(77, 5)) & 255u) / 256.0 < u_calm);
  if (!block && !house) {
    // Only its grains: water, fog and grass lie there too.
    if (c != 0 || !(${[...'.,:`+_'].map((mark) => `glyph == ${letter(mark)}`).join(' || ')})) discard;
    o_pick = vec4(pick.rgb * mix(1.0, ${float(BLOCK.bare)}, toned * smoothstep(0.0, ${float(BLOCK.few[1])}, near)), pick.a);
    return;
  }
  if (block && !roof && built < ${float(BLOCK.built[0])}) {
    // Grains of bare earth beside the last houses say nothing from here.
    if (near == 0.0 || (glyph != '.' && glyph != ',' && glyph != ${letter('`')})) discard;
    put(' ', vec3(0.0), seen);
    return;
  }
  bool stands = house && !(${among(CIVIC).replaceAll('||', '&&').replaceAll('==', '!=')});
  if (house && !stands && near > 0.9) {
    // One roof as far as one can see, not many small ones side by side.
    uint whose = idAt(sub);
    stands = true;
    for (int i = 0; i < 4; i++) if (idAt(subOf(mid + vec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5) * ${float(BLOCK.around[0])} * u_perMeter)) != whose) stands = false;
  }
  if (stands && !block) discard;
  // What was drawn before is as dim already as a focus on something else leaves it, so put() is not for it.
  o_pick.a = block ? float('#' + 128) / 255.0 : pick.a;
  if (stands) {
    o_pick.rgb = min(pick.rgb * mix(1.0, ${float(BLOCK.stands)}, u_calm), 1.0);
    return;
  }
  // Nobody knows the quarters of a past year.
  int quarter = quarterAt(mid, u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep);
  vec3 tone = ${(['center', 'estate', 'waterside', 'town'] as const).map((q) => `quarter == ${is(q)}${q === 'town' ? ' || quarter < 0' : ''} ? ${asVec3(BLOCK_TONES[q])} : `).join('')}${asVec3(BLOCK_TONES.country)};
  vec3 hue = tone * u_air;
  vec3 worn = mix(pick.rgb, hue / max(hue.r, max(hue.g, hue.b)) * max(pick.r, max(pick.g, pick.b)), ${float(BLOCK.toned)} * toned);
  if (!block) {
    o_pick.rgb = worn;
    return;
  }
  float light = mix(${BLOCK.light.map(float).join(', ')}, smoothstep(${BLOCK.built.map(float).join(', ')}, built));
  // With few others around, a house is what there is to see.
  if (roof) light = max(light, mix(${float(BLOCK.lone)}, ${float(BLOCK.light[0])}, smoothstep(${BLOCK.few.map(float).join(', ')}, near)));
  tone *= u_air * light;
  if (u_focus) tone *= 0.35;
  if (state == ${CellState.hover}) tone *= ${float(BLOCK.pointed)};
  o_pick.rgb = roof ? mix(worn, tone, u_calm) : ${float(BLOCK.between)} * tone;
}
`);
