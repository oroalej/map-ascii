/**
 * What stands on the roofs of a map that leans (drawings/roof-things.ts): the same things at the same
 * places as on a flat one (roofs.ts `chosenGlsl`), but each a small model of lines and flat pieces
 * under what is seen of it from above. Nobody keeps a list of them: every place of a lattice over the
 * ground is asked once a picture what stands on its bit of a roof (`roofSitesFragment`, a texel a
 * place), and is then that model, a part an instance. Drawn on by `uprightFragment`.
 */
import { PastBit, RoofMake } from '../../classes';
import { ROOF_HALF } from '../../glyphs/roofs';
import { SKY } from '../../life/sky';
import { SCENE } from '../../scene';
import { cellHashGlsl } from '../hash';
import { openGlsl } from '../tilt';
import { builtGlsl, chosenGlsl, fitsGlsl, idGlsl, slabGlsl, PLAIN, type Kits } from './roofs';
import { raiseGlsl, Upright } from './upright';
export { uprightFragment as roofThingsFragment } from './upright';

/** On so many of 16 blocks of a slope stands something, and where it isn't what a flat map shows, an aerial. */
const AERIALS = 11;
/** Added to a place's column and row, which may lie before the screen's first. */
const BEFORE = 4096;

type Things = Record<'kinds' | 'aerial' | 'dish', number>;
/** What stands at each place: nothing, or its number from 1 and its dice, where, and how high its roof is. */
export const roofSitesFragment = (
  kits: Kits,
  { kinds, aerial, dish }: Things,
) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_subClass;
uniform sampler2D u_subId;
uniform vec2 u_size;             // the scene, in its own px
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_perMeter;
uniform int u_slabs;             // which paints are bare concrete, a bit each
uniform ivec3 u_things[${kinds}];    // each thing's columns, rows and first row in the roofs' own sheet
uniform vec3 u_lattice;          // its first place, and how far apart they are, m
layout(location = 0) out uvec4 site;
${cellHashGlsl}
${builtGlsl}
${openGlsl}
${idGlsl}
${slabGlsl}
float metersAcross() { return u_box.x / u_perMeter; }
vec2 metersAt(vec2 at) { return mod(u_meterOrigin + (at + u_shift) / u_cell * u_meterStep, ${SKY.wrap}.0); }
bvec2 faceOf(vec4 record) { return greaterThan(record.ga, vec2(0.5)); }
bool stands_(vec2 mid, ivec2 sub, mat2 walls, bool slab, out int kind, out vec2 place, out uint dice_) {
${chosenGlsl(kits, 'kind', 'place', AERIALS)}
  // From straight above nobody makes these out: a mast on a house's roof, or a dish. Only its foot
  // has to have room.
  if (!slab && (h & 15u) > 3u) {
    kind = ${aerial};
    stamp = ivec3(1, 1, 0);
  }
  dice_ = h >> 24u;
  vec2 heart = floor((place + u_offset) / u_box);
${fitsGlsl}
  return true;
}
void main() {
  site = uvec4(0u);
  vec2 cell = u_lattice.xy + floor(gl_FragCoord.xy);
  vec2 mid = ((cell + 0.5) * u_lattice.z - u_meterOrigin) / u_meterStep * u_cell - u_shift;
  if (any(lessThan(mid, vec2(0.0))) || any(greaterThan(mid, u_size * ${SCENE}.0))) return;
  ivec2 sub = subOf(mid);
  float high = highAt(sub);
  if (high == 0.0) return;
  int byte_ = paintByte(sub), make = byte_ & ${RoofMake.canopy};
  bool slab = slabAt(sub);
  if ((byte_ & ${PastBit.past}) != 0 || make == ${RoofMake.canopy} || make == ${RoofMake.hall} || openAt(sub)) return;
  if (!slab && 2.0 * texelFetch(u_subClass, sub, 0).b * ${ROOF_HALF} < ${PLAIN}.0 * metersAcross()) return;
  float turn = texelFetch(u_subAttr, sub, 0).b * 3.14159265;
  vec2 ridge = vec2(cos(turn), sin(turn));
  int kind;
  vec2 place;
  uint dice;
  if (!stands_(mid, sub, mat2(ridge, vec2(-ridge.y, ridge.x)), slab, kind, place, dice)) return;
  // It is this place's own if it is nearer to no other.
  if (floor((u_meterOrigin + (place + u_shift) / u_cell * u_meterStep) / u_lattice.z) != cell) return;
  // Some have a dish instead of an aerial.
  if (kind == ${aerial} && (dice & 3u) == 0u) kind = ${dish};
  site = uvec4(uint(kind + 1) | dice << 8u, uvec2(floor((place + u_offset) / u_box) + ${BEFORE}.0), floatBitsToUint(high));
}
`;

export const roofThingsVertex = ({
  kinds,
  parts,
  washing,
  aerial,
  dish,
}: Things & Record<'parts' | 'washing', number>) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform highp usampler2D u_sites;
uniform sampler2D u_models;      // each thing's records, four texels a part
uniform ivec3 u_things[${kinds}];    // each thing's columns, rows and first row in the roofs' own sheet
uniform float u_washing;         // how many of the washing lines have their clothes out
uniform int u_row;               // how many places there are to a row
${raiseGlsl}
void main() {
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  int piece = gl_VertexID / 6, index = piece / ${parts}, part = piece % ${parts}, corner = gl_VertexID % 6;
  uvec4 site = texelFetch(u_sites, ivec2(index % u_row, index / u_row), 0);
  if (site.x == 0u) return;
  int model = int(site.x & 255u) - 1, kind = model == ${dish} ? ${aerial} : model;
  uint dice = site.x >> 8u;
  vec4 one[4];
  for (int i = 0; i < 4; i++) one[i] = texelFetch(u_models, ivec2(part * 4 + i, model), 0);
  if (one[3].w == 0.0) return;
  // As wide as what is seen of it from above, and as high as it is.
  mat2 units = mat2(float(u_things[kind].x) * 0.5 * u_box.x, 0.0, 0.0, float(u_things[kind].y) * 0.5 * u_box.y);
  vec2 heart = (vec2(site.yz) - ${BEFORE}.0 + 0.5) * u_box - u_offset;
  raise(corner < 3 ? corner : corner == 5 ? 3 : 5 - corner, units, heart, uintBitsToFloat(site.w), one[0].xyz, one[1].xyz, one[2].xyz, vec4(one[0].w, one[1].w, one[2].w, one[3].x));
  if (kind == ${washing} && v_kind == ${Upright.stamp}) {
    // As on a flat map: each line is hung out and taken in by itself, and a gust blows it to one side.
    vec2 press = airAt(heart);
    int look = float(dice) / 255.0 >= u_washing ? 1 : length(press) < 0.18 ? 0 : (press.x < 0.0 ? 4 : 2) + (int(u_time * 2.5) + int(dice) & 1);
    v_picture.z += look * v_picture.y;
  }
}
`;
