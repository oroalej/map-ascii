/**
 * Cell pass: rasterize tile geometry into a framebuffer with one pixel per cell (and again at SUB
 * samples per cell for sub-cell edges, glyphs/select.ts). Three render targets: class id (RGBA8,
 * red only), attributes (RGBA8: height, flags, variant), and packed feature id (RGBA8). Features
 * get a depth from their class priority, so the depth test keeps the winning class.
 *
 * Zoom crossfades (classes.ts `classVisibility`): a class partly shown keeps only that share of
 * its cells, picked by a per-cell hash of the world cell, so it dissolves into what is under it
 * and the pattern stays put while panning.
 */
import { MOST_TREE_SPECIES } from '@atlas/shared';
import {
  classId,
  BANDS,
  TREE_BAND,
  TREE_WALL,
  Flags,
  MAX_CLASSES,
  TIER_STEP,
  PavingVariant,
  pavingOverrideDepth,
  wildDepth,
} from '../classes';
import { ROOF_HALF, ROOF_REACH, RoofBit } from '../glyphs/roofs';
import { ROAD_AREA_ZOOM } from '../glyphs/select';
import { riverGlsl } from './band';
import { float } from './float';
import { cellHashGlsl } from './hash';
import { packedGlsl } from './packed';
import { vegetationGlsl } from './vegetation';
import { BED_RISE_M, BROOK_GRAVEL, RiverPart } from '../life/river-look';
import { WIND_PRESETS, WIND_VARIATION } from '../life/wind';

/** Matches the strength used by raster geometry's reserved crown sweep. */
export const CROWN_WIND_MAX =
  Math.max(...Object.values(WIND_PRESETS)) * (1 + WIND_VARIATION.breathe);

/** How many trees can be open at once (touch/parting.ts): mapped ones, and with them places in a wood. */
export const PARTED = { trees: 4, all: 6 } as const;

/** What the satellites' map (raster/greens.ts) is made of. */
const WILD = ['trees', 'grass', 'farmland'];

export const cellVertex = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_pos;  // whole numbers, as shares (packed.ts); so are the next and a_ridge
layout(location = 1) in vec4 a_meta; // class, height, flags, variant
layout(location = 2) in uint a_id;
layout(location = 3) in float a_ridge; // crowns: reach from the trunk; pitched roofs: half their width
layout(location = 4) in vec4 a_surface; // crowns: x, y, 0, tree (raster/tree-records.ts); roofs: along, across, ridgeHalf, endScale

uniform mat4 u_matrix; // tile units -> cell-grid clip space (affine: the map is flat)
uniform vec2 u_surfaceScale; // packed roofs, which are shares: the greatest distance, m, and endScale; float surfaces: 1,1
uniform float u_depth[${MAX_CLASSES}];
uniform float u_vis[${MAX_CLASSES}]; // 0-1 per class id
uniform float u_zoom;
uniform int u_roadMask; // carriageway class ids
uniform int u_ground[${MAX_CLASSES}]; // classes.ts groundClasses
uniform float u_groundDepth; // their height-less features' depth
uniform int u_crownClass;   // tree crowns, which sway in the wind
uniform vec4 u_bare[${MOST_TREE_SPECIES}];  // which of them are too bare to hide anyone (species.ts)
uniform vec4 u_parted[${PARTED.trees}];   // and those whose leaves are aside (touch/parting.ts): the trunk's cell, how far off that may be, and the tree
uniform float u_time;       // seconds
uniform float u_wind;       // 1, or 0 with reduced motion
uniform vec2 u_grid;        // the cell grid's columns and rows
uniform ivec2 u_origin;     // world cell of grid cell (0, 0)

flat out vec4 v_meta;
flat out uint v_id;
flat out float v_vis;
out vec4 v_surface;
flat out int v_crown;
flat out float v_tint; // crowns: which of glyphs/select.ts CROWN_LIGHT's tints is their tree's
flat out float v_half; // roofs: ridge to eaves, m
flat out int v_river; // raster/banks.ts RiverPart

// Features' depths fall in [0.2, 1); anything past 1 is clipped.
const float SPLIT = 0.2;

${packedGlsl}
${cellHashGlsl}
${vegetationGlsl}

int maskBit(int mask, int cls) { return cls < 32 ? ((mask >> cls) & 1) : 0; }

void main() {
  vec4 meta = bytes(a_meta);
  float ridge = shorts(vec4(a_ridge)).x;
  int cls = int(meta.x + 0.5);
  bool crown = cls == u_crownClass;
  int tree = crown ? int(a_surface.w + 0.5) : 0;
  vec2 dice = vec2(tree >> 2 & 2047, tree >> 13) / vec2(1024.0, 1023.0);
  for (int i = 0; crown && i < ${MOST_TREE_SPECIES}; i++)
    if (dice.x >= u_bare[i].x && dice.x < u_bare[i].y && dice.y > u_bare[i].z && dice.y < u_bare[i].w) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      return;
    }
  if (crown && u_parted[0].z > 0.0) {
    vec2 trunk = ((u_matrix * vec4(shorts(a_pos.xyxy).xy - a_surface.xy * ridge, 0.0, 1.0)).xy * 0.5 + 0.5) * u_grid;
    for (int i = 0; i < ${PARTED.trees}; i++)
      if ((tree >> 2) == int(u_parted[i].w) && distance(trunk, u_parted[i].xy) < u_parted[i].z) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        return;
      }
  }
  vec4 clip = u_matrix * vec4(shorts(a_pos.xyxy).xy, 0.0, 1.0);
  // Branches swing in the wind (glyphs/select.ts swayOffset): each vertex by the gust where it
  // is and its reach from the trunk (ridge, tile units), so the tips swing most and the lobes
  // move out of step, and spring back in the wake behind a gust.
  if (crown && (u_wind > 0.0 || u_cursorWind.z > 0.0)) {
    vec2 cell = (clip.xy * 0.5 + 0.5) * u_grid;
    vec2 front = u_wind * treeFront(u_origin + ivec2(floor(cell)), u_time);
    vec2 dir;
    front.x = min(combineWind(front.x, u_windDir, cell, dir), ${float(CROWN_WIND_MAX)});
    float cellsPerUnit = length(u_matrix[0].xy * u_grid * 0.5);
    vec2 sway = swayOffset(ridge * cellsPerUnit, front.x, front.y, u_time, float((gl_VertexID + (tree >> 2)) % 13), dir);
    clip.xy += sway / u_grid * 2.0;
  }
  // Taller features win within a tier (meta.y is height in meters, 0–255).
  float depth = u_depth[cls] - meta.y / 255.0 * ${TIER_STEP * 0.9};
  // A terrace is still paving: its sub-meter surface beats the parent plaza without
  // gaining the priority of a roof or covering planted islands.
  if (cls == ${classId('paving')} && meta.w > 0.0) depth -= ${TIER_STEP * 0.01};
  // A wall of trees stands between two fields, over whatever outline they have.
  if (cls == ${classId('trees')} && meta.w == ${float(TREE_WALL)}) depth -= ${TIER_STEP * 0.01};
  if (cls == ${classId('paving')} && meta.w == ${float(PavingVariant.override)})
    depth = ${float(pavingOverrideDepth())};
  // High water goes over grass and soil, but under the crowns of the trees that stand in it.
  if (cls == ${classId('water_area')} && meta.w == ${float(RiverPart.flood)}) depth = u_depth[u_crownClass] + ${float(TIER_STEP * 0.5)};
  if ((int(meta.z + 0.5) & ${Flags.crossing}) != 0 && meta.y == 0.0) depth -= ${TIER_STEP * 0.01};
  // Grounds (no height) go under the grass, parks, and water on them.
  if (u_ground[cls] == 1 && meta.y == 0.0) depth = u_groundDepth;
  if (meta.y == 0.0 && (int(meta.z + 0.5) & ${Flags.wild}) != 0 && (${WILD.map((name) => `cls == ${classId(name)}`).join(' || ')})) depth = ${float(wildDepth())};
  // Classes outside their zoom band are pushed out of the depth range (clipped).
  float vis = u_vis[cls];
  if (vis <= 0.0) depth = 2.0;
  // Carriageways are 1-cell lines until Place level, then strips of their real width.
  bool corridor = (int(meta.z + 0.5) & ${Flags.corridor}) != 0;
  bool carriageway = maskBit(u_roadMask, cls) == 1;
  if (corridor && u_zoom < ${float(ROAD_AREA_ZOOM)}) depth = 2.0;
  if (carriageway && !corridor && u_zoom >= ${float(ROAD_AREA_ZOOM)}) depth = 2.0;
  depth = depth > 1.0 ? 2.0 : SPLIT + (depth + 1.0) * 0.5 * (1.0 - SPLIT);
  gl_Position = vec4(clip.xy, depth, 1.0);
  gl_PointSize = 1.0;
  v_meta = meta;
  v_id = a_id;
  v_vis = vis;
  v_surface = crown ? a_surface : a_surface * vec4(vec3(u_surfaceScale.x), u_surfaceScale.y);
  v_crown = crown ? 1 : 0;
  v_half = ridge / ${ROOF_REACH}.0;
  v_river = cls == ${classId('river_bed')} ? ${RiverPart.bed} :
    cls == ${classId('water_river')} ? (meta.w > 0.0 ? ${RiverPart.brook} : ${RiverPart.water}) :
    cls == ${classId('water_area')} ? int(meta.w + 0.5) : 0;
  v_tint = float(tree & 3);
}
`;

export const cellFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

flat in vec4 v_meta;
flat in uint v_id;
flat in float v_vis;
in vec4 v_surface;
flat in int v_crown;
flat in float v_tint;
flat in float v_half;
flat in int v_river;

uniform float u_river;  // how high the rivers stand (life/year.ts)
uniform float u_flood;  // how much of the strips beside them is under water (life/river-look.ts)
uniform ivec2 u_origin; // world cell of texel (0, 0)
uniform ivec2 u_sub;    // samples per cell: 1 x 1, or SUB for the sub-cell targets
uniform sampler2D u_crownBaseClass;
uniform sampler2D u_crownBaseAttr;
uniform int u_crownSurfaces[${MAX_CLASSES}];
uniform bool u_band;            // rivers are bands that no crown breaks (shaders/band.ts)
uniform float u_crownOverDepth; // above roads, below point markers

layout(location = 0) out vec4 o_class;
layout(location = 1) out vec4 o_attr;
layout(location = 2) out vec4 o_id;

${cellHashGlsl}
${riverGlsl}

void main() {
  gl_FragDepth = gl_FragCoord.z;
  if (v_crown == 1) {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 under = texelFetch(u_crownBaseClass, p, 0);
    if (u_band && ofRiver(under)) discard;
    int base = int(under.r * 255.0 + 0.5);
    int surface = u_crownSurfaces[base];
    float height = texelFetch(u_crownBaseAttr, p, 0).r * 255.0;
    // Ground-height building classes are grounds. Equal-height roofs win.
    if (surface == 2 && height > 0.0 && v_meta.y <= height + 0.01) discard;
    if (surface == 1 || (surface == 2 && height > 0.0)) {
      float depth = u_crownOverDepth - v_meta.y / 255.0 * ${TIER_STEP * 0.9};
      // Match the vertex shader's clip-depth split and the window-depth transform.
      gl_FragDepth = 0.8 + depth * 0.2;
    }
  }
  if (v_vis < 1.0) {
    // Hashed by cell, so the sub-cell samples keep the same cells as the cell pass.
    uint h = cellHash(u_origin + ivec2(gl_FragCoord.xy) / u_sub);
    if (float(h >> 8u) / 16777216.0 >= v_vis) discard;
  }
  // A river's banks: as much of their strips as it has drawn back, or risen over them.
  if (v_river == ${RiverPart.bed} && v_surface.x > -u_river) discard;
  if (v_river == ${RiverPart.flood} && v_surface.x > u_flood) discard;
  // Of water, whether it is a river's, and less so where that is only a line (shaders/drawings/low.ts
  // OWN); of woods, whether they are a band.
  float told = v_river != 0 ? (v_river == ${RiverPart.brook} ? 0.7 : 1.0) : v_meta.x != ${float(classId('trees'))} ? 0.0
    : v_meta.w == ${float(TREE_BAND)} ? ${float(BANDS.band)} : v_meta.w == ${float(TREE_WALL)} ? ${float(BANDS.wall)} : 0.0;
  o_class = vec4(v_meta.x / 255.0, told, 0.0, 1.0);
  // Where on a pitched roof this is (glyphs/roofs.ts): what the roofs are drawn from.
  float roof = 0.0;
  if ((int(v_meta.z + 0.5) & ${Flags.ridged}) != 0) {
    float reach = clamp(v_half, 0.25, ${float(ROOF_HALF)}), across = v_surface.y / reach, scale = v_surface.w;
    float end = scale > 0.0 ? scale * (abs(v_surface.x) - v_surface.z) / reach : -2.0;
    vec2 place = vec2(across, end - abs(across));
    place = 0.5 + 0.5 * sign(place) * sqrt(min(abs(place), 1.0));
    o_class.gba = vec3(place.x, reach / ${float(ROOF_HALF)}, place.y);
    roof = float(${RoofBit.pitched} + (v_surface.x > 0.0 ? ${RoofBit.front} : 0) + int(scale * ${RoofBit.scale}.0 + 0.5));
  }
  o_attr = vec4(v_meta.y / 255.0, v_meta.z / 255.0, v_meta.w / 255.0, roof / 255.0);
  // Crown cells don't need building flags/roof variants. Carry their local surface and tint.
  if (v_crown == 1) {
    o_attr.gb = v_surface.xy * 0.5 + 0.5;
    o_attr.a = v_tint / 255.0;
  }
  if (v_river == ${RiverPart.bed})
    // How much sand is in it, and how far it is from the water.
    o_attr = vec4(0.0, 0.0, v_surface.z, clamp((-u_river - v_surface.x) * v_surface.y / ${float(BED_RISE_M)}, 0.0, 1.0));
  else if (v_river == ${RiverPart.brook} && float(cellHash(u_origin + ivec2(gl_FragCoord.xy) / u_sub) & 255u) < -${float(BROOK_GRAVEL * 255)} * u_river) {
    // One that is only a line breaks up over its gravel.
    o_class.r = ${float(classId('river_bed'))} / 255.0;
    o_attr = vec4(0.0, 0.0, 0.2, 0.3);
  }
  o_id = vec4(uvec4(v_id, v_id >> 8u, v_id >> 16u, v_id >> 24u) & 255u) / 255.0;
}
`;
