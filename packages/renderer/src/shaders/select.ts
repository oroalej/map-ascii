/**
 * Select pass: per cell, pick the glyph from the class, its neighbors, and the world position.
 * It mirrors `glyphs/select.ts` (the unit-tested CPU version). Output 0 (RGBA8): glyph atlas
 * index, class id, the cell's state (picking.ts `cellState`: hover, highlighted, selected; plus
 * `EDGE_STATE` for a sub-cell edge, and vegetation's wind level and tone; see glyphs/select.ts),
 * and the class whose fill is the cell's background. Output 1 (RGBA8, `shadeTex`): the light from
 * soft shadows and contact shade, red the ground's and green the cell's own (glyphs/select.ts
 * `shadeTexel`), and blue the depth of water (`waterDepth`).
 *
 * Flat views also get the cell pass at `SUB` samples per cell: where an area's edge crosses a
 * cell, the cell draws the sextant of the samples inside it (glyphs/select.ts `subcellEdge`).
 */
import {
  classId,
  Flags,
  Marking,
  MAX_CLASSES,
  PavingVariant,
  pavingOverrideBase,
} from '../classes';
import { CellState, MAX_HIGHLIGHT } from '../picking';
import {
  BUILDING_STEPS,
  EDGE_STATE,
  LIGHT_INK,
  SHADOW,
  STANDING_KINDS,
  STANDING_STATE,
  DEFAULT_SUN,
  GUST_STEPS,
  Tone,
  TREE_WIND,
  TONE_SHIFT,
  WIND_SHIFT,
  FALLING,
  kindCodes,
  OUTLINE_ZOOM,
  RIDGE_VARIANT,
  ARROW_VARIANT,
  RISING,
  ROAD_AREA_ZOOM,
  RoofCode,
  ROOF_ROW,
  ROOF_ZOOM,
  SEXTANT_ROW,
  SUB,
  WALL_DOUBLE_ROW,
  WALL_SINGLE_ROW,
  WATER_DEPTH,
  WATER_RIPPLE,
  WATER_STROKE_GLYPHS,
  WaterStroke,
} from '../glyphs/select';
import { cellHashGlsl } from './hash';
import { vegetationGlsl } from './vegetation';
import { cloudGlsl, cloudUniformsGlsl, lampGlsl } from './glyph';
import { skyNoiseGlsl } from '../life/sky';
import { LampState } from '../life/lights';
import { BRAKE_GLOW } from '../life/lamps';
import { partyWallsGlsl } from './party-walls';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const selectFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_class;
uniform sampler2D u_attr;
uniform sampler2D u_id;           // packed feature ids
uniform sampler2D u_baseClass;    // underlying geometry before animated crowns
uniform sampler2D u_baseAttr;
uniform sampler2D u_baseId;
uniform sampler2D u_table;        // MAX_VARIANTS x MAX_CLASSES glyph indices (+ wall rows)
uniform bool u_waterDepth;        // quality.ts waterDetail
uniform int u_kind[${MAX_CLASSES}];
uniform int u_count[${MAX_CLASSES}];
uniform int u_connect[${MAX_CLASSES}];
uniform ivec2 u_origin;           // world cell of texel (0, 0)
uniform float u_time;             // seconds; 0 with reduced motion
uniform int u_cropStage;
uniform float u_cropProgress;
uniform float u_wind;             // wind over grass: 1, or 0 with reduced motion
uniform float u_zoom;
uniform bool u_shadows;
uniform float u_cellShade;        // 0-1: how much of it cells show, on ground and roofs (shadows.ts)
uniform bool u_awnings;
uniform int u_seeThrough;         // class ids outlines look through (bitmask)
uniform int u_roadMask;           // carriageway class ids (bitmask)
uniform bool u_pavingVisible;    // the cell pass can draw paving at the camera zoom
uniform float u_cellAspect;       // cell height / width, for ridge directions
uniform bool u_fine;              // a fine cell step (density.ts): outlines are sub-cell rims
uniform uint u_hover;             // feature index under the pointer (0 = none)
uniform uint u_selected;          // selected feature index (0 = none)
uniform uvec4 u_highlight[${MAX_HIGHLIGHT / 4}]; // highlighted feature indices, four per entry
uniform int u_highlightCount;
uniform sampler2D u_subClass;     // the cell pass at SUB samples per cell
uniform sampler2D u_subAttr;
uniform sampler2D u_subId;
uniform int u_area[${MAX_CLASSES}];
uniform vec3 u_sun;               // toward the sun (x east, y south), tan(altitude); z <= 0: none
uniform vec2 u_cellMeters;        // a cell's width and height in meters (flat views) // 1 for area classes, which draw sub-cell edges
uniform vec2 u_sunStep;           // cells per meter toward the sun
uniform vec2 u_sunSide;           // a penumbra ray's offset across the sun line, in cells
// The frame's lighting, as the glyph pass gets it (passes.ts frameLighting): grass ink follows it.
uniform float u_daylight;
uniform sampler2D u_light;
uniform float u_lampShow;
uniform float u_lifeTime;
uniform bool u_shimmer;
uniform sampler2D u_effectClocks;
uniform bool u_hasEffectClocks;
uniform vec3 u_haunts[8];
uniform int u_hauntCount;
uniform vec2 u_hauntOrigin;
uniform vec2 u_hauntCell;
${cloudUniformsGlsl}

layout(location = 0) out vec4 o_glyph;
layout(location = 1) out vec4 o_shade;

// This cell's state (picking.ts cellState, plus EDGE_STATE) and the class whose fill is its
// background, set in main.
float g_state = 0.0;
int g_bg = 0;
// A vegetation cell's wind level (windLevel) and tone (Tone), which the glyph pass lights and tints.
int g_wind = 0;
int g_tone = 0;

// The glyph's place in u_table, or x -1 for a blank cell, and the class it is drawn as.
ivec2 g_at = ivec2(-1, 0);
int g_cls = 0;

int classAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_class, 0) - 1);
  return int(texelFetch(u_class, p, 0).r * 255.0 + 0.5);
}

${cellHashGlsl}
${vegetationGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${lampGlsl}

// The neighbour on side i: north, east, south, west (the order of Dir's bits).
ivec2 sideStep(int i) {
  return i == 0 ? ivec2(0, -1) : i == 1 ? ivec2(1, 0) : i == 2 ? ivec2(0, 1) : ivec2(-1, 0);
}
// The diagonal neighbours: both on the rising stroke, then both on the falling one.
ivec2 cornerStep(int i) {
  return i == 0 ? ivec2(1, -1) : i == 1 ? ivec2(-1, 1) : i == 2 ? ivec2(-1, -1) : ivec2(1, 1);
}

vec4 idAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_id, 0) - 1);
  return texelFetch(u_id, p, 0);
}

// Crowns cover geometry, without making new road curbs or roof walls along their rims.
bool crownAt(ivec2 p) { return classAt(p) == ${classId('tree_crown')}; }
int groundClassAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_class, 0) - 1);
  int c=classAt(p);
  return c==${classId('tree_crown')} ? int(texelFetch(u_baseClass, p, 0).r * 255.0 + 0.5) : c;
}
vec4 groundAttrAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_class, 0) - 1);
  return crownAt(p) ? texelFetch(u_baseAttr, p, 0) : texelFetch(u_attr, p, 0);
}
vec4 groundIdAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_class, 0) - 1);
  return crownAt(p) ? texelFetch(u_baseId, p, 0) : idAt(p);
}

uint unpackId(vec4 id) {
  // The top byte is a roof's paint (raster/geometry.ts paintedId).
  uvec3 b = uvec3(id.rgb * 255.0 + 0.5);
  return b.r | (b.g << 8u) | (b.b << 16u);
}

// The way toward the sun on the grid (x east, y south), or a fixed northwest at night.
vec2 sunDir() {
  return u_sun.z > 0.0 ? normalize(u_sun.xy) : vec2(${float(DEFAULT_SUN[0])}, ${float(DEFAULT_SUN[1])});
}

// A feature's highlight state (picking.ts cellState).
float stateOf(uint fid) {
  if (fid == 0u) return 0.0;
  if (fid == u_selected) return ${CellState.selected}.0;
  for (int i = 0; i < ${MAX_HIGHLIGHT}; i++) {
    if (i >= u_highlightCount) break;
    if (u_highlight[i >> 2][i & 3] == fid) return ${CellState.highlight}.0;
  }
  return fid == u_hover ? ${CellState.hover}.0 : 0.0;
}

int maskBit(int mask, int cls) { return cls < 32 ? ((mask >> cls) & 1) : 0; }

// The class whose fill shows under a cell: its own, except carriageways drawn as 1-cell lines.
int fillClass(int cls) {
  bool line = maskBit(u_roadMask, cls) == 1 && u_zoom < ${float(ROAD_AREA_ZOOM)};
  return line ? 0 : cls;
}

// The wall row a feature's outline uses at this zoom, or -1 (glyphs/select.ts wallStyle).
int wallRowFor(int kind, vec4 attr, int cls) {
  if (cls == ${classId('paving')} && attr.b > 0.0 && u_zoom >= ${float(OUTLINE_ZOOM.building)}) return ${WALL_SINGLE_ROW};
  // Low stone edges keep an outline even when their height rounds to zero in the byte buffer.
  if (kind == ${kindCodes.seating} && u_zoom >= ${float(OUTLINE_ZOOM.building)}) return ${WALL_SINGLE_ROW};
  // Crown gb attributes encode the local surface, rather than feature flags.
  if (kind == ${kindCodes.foliage}) return -1;
  int flags = int(attr.g * 255.0 + 0.5);
  if ((flags & ${Flags.landmark}) != 0 && u_zoom >= ${float(OUTLINE_ZOOM.landmark)}) {
    // A landmark ground (a campus: building class, no height) is no more outlined than any other.
    if (kind != ${kindCodes.building}) return ${WALL_SINGLE_ROW};
    return attr.r > 0.0 ? ${WALL_DOUBLE_ROW} : -1;
  }
  // Grounds (no height) are never outlined.
  if (kind == ${kindCodes.building} && attr.r > 0.0 && u_zoom >= ${float(OUTLINE_ZOOM.building)}) {
    return ${WALL_SINGLE_ROW};
  }
  return -1;
}

bool isArea(int c) {
  return u_area[c] == 1;
}

bool isBuilding(int c) {
  return u_kind[c] == ${kindCodes.building};
}

// CPU twin: glyphs/select.ts edgeForegroundWins.
bool pavingOverride(int c, vec4 attr) {
  return c == ${classId('paving')} && int(attr.b * 255.0 + 0.5) == ${PavingVariant.override};
}
bool belowPavingOverride(int c, vec4 attr) {
  return !pavingOverride(c, attr) && (
    ${pavingOverrideBase.map((cls) => `c == ${classId(cls)}`).join(' || ')} ||
    (isBuilding(c) && attr.r == 0.0)
  );
}
bool edgeForegroundWins(int c, vec4 attr, int fg, vec4 fgAttr) {
  bool crown = c == ${classId('tree_crown')};
  bool underCrown = fg == ${classId('tree_crown')};
  bool standing = isBuilding(c) && attr.r > 0.0;
  bool underRoof = isBuilding(fg) && fgAttr.r > 0.0;
  if (crown && (underRoof || underCrown)) return attr.r > fgAttr.r;
  if (underCrown && standing) return attr.r >= fgAttr.r;
  if (pavingOverride(c, attr)) return belowPavingOverride(fg, fgAttr);
  if (pavingOverride(fg, fgAttr)) return c != 0 && !belowPavingOverride(c, attr);
  return crown || (!underRoof && standing);
}

int subClassAt(ivec2 q) {
  return int(texelFetch(u_subClass, q, 0).r * 255.0 + 0.5);
}

// Sub-cell edge (glyphs/select.ts subcellEdge): picks the sextant and returns true, or returns
// false if the cell keeps its glyph. cls is the cell's class (0 for none), id its feature.
bool subcellEdge(ivec2 p, int cls, vec4 id) {
  ivec2 base = p * ivec2(${SUB.cols}, ${SUB.rows});
  vec4 centerAttr = texelFetch(u_attr, p, 0);
  bool nonArea = cls != 0 && !isArea(cls);
  bool centerBelowOverride = belowPavingOverride(cls, centerAttr);
  // Non-area ground (terrain) participates only beside an opt-in paving surface.
  // Keep its legacy edge behavior when no override reaches this cell.
  bool terrain = nonArea && maskBit(u_roadMask, cls) == 0;
  if (terrain && (!u_pavingVisible || !centerBelowOverride)) return false;
  bool besideOverride = false;
  int fg = isArea(cls) ? cls : 0;
  vec4 fgId = id;
  vec4 fgAttr = centerAttr;
  for (int i = 0; i < ${SUB.cols * SUB.rows}; i++) {
    ivec2 q = base + ivec2(i % ${SUB.cols}, i / ${SUB.cols});
    int c = subClassAt(q);
    if (!isArea(c)) continue;
    if (nonArea && c != ${classId('tree_crown')} &&
        (!centerBelowOverride || c != ${classId('paving')})) continue;
    vec4 sampleAttr = texelFetch(u_subAttr, q, 0);
    bool over = pavingOverride(c, sampleAttr);
    besideOverride = besideOverride || over;
    if (nonArea && c != ${classId('tree_crown')} && !(centerBelowOverride && over)) continue;
    if (fg == 0 || edgeForegroundWins(c, sampleAttr, fg, fgAttr)) {
      fg = c;
      fgId = texelFetch(u_subId, q, 0);
      fgAttr = sampleAttr;
    }
  }
  if (terrain && !besideOverride) return false;
  // A walled feature keeps whole-cell wall glyphs, except on the fine steps: there a wall glyph is
  // a pixel wide and steps a whole cell at a time, so the rim follows the footprint by sixths.
  if (fg == 0 || (!u_fine && wallRowFor(u_kind[fg], fgAttr, fg) >= 0)) return false;
  int mask = 0;
  int bg = 0;
  for (int i = 0; i < ${SUB.cols * SUB.rows}; i++) {
    ivec2 q = base + ivec2(i % ${SUB.cols}, i / ${SUB.cols});
    if (texelFetch(u_subId, q, 0) == fgId) mask |= 1 << i;
    else if (bg == 0) bg = subClassAt(q);
  }
  if (mask == 0 || mask == 63) return false;
  g_state = stateOf(unpackId(fgId)) + ${EDGE_STATE}.0;
  g_bg = fillClass(bg);
  g_at = ivec2(mask % 32, ${SEXTANT_ROW} + mask / 32);
  g_cls = fg;
  return true;
}

// Wall mask (glyphs/select.ts wallMask): -1 inside the feature, else the N/E/S/W join bits.
// A neighbor is outside if it is another feature, unless its class is see-through.
// For curbs, "outside" means any class that is neither a carriageway nor see-through (curbs).
// Wall modes: a feature's outline, or a carriageway's curbs.
int awningSide(ivec2 p, vec4 id) {
  for (int side = 0; side < 4; side++) {
    ivec2 dir = sideStep(side);
    if (idAt(p + dir) == id) continue;
    for (int step = 1; step <= 3; step++) {
      int c = classAt(p + dir * step);
      if (maskBit(u_roadMask, c) != 0 || c == ${classId('path')}) return side;
      if (u_kind[c] == ${kindCodes.building} || u_kind[c] == ${kindCodes.water}) break;
    }
  }
  return -1;
}

const int OUTLINE = 0;
const int CURBS = 1;

${partyWallsGlsl}

// The 3x3 first, then the rest of the 5x5, which only a party wall's contact needs.
const ivec2 WALL_ORDER[25] = ivec2[25](
  ${[1, 2]
    .flatMap((ring) =>
      Array.from({ length: 25 }, (_, i) => [(i % 5) - 2, Math.floor(i / 5) - 2] as const).filter(
        ([x, y]) => Math.max(Math.abs(x), Math.abs(y)) < 2 === (ring === 1),
      ),
    )
    .map(([x, y]) => `ivec2(${x}, ${y})`)
    .join(', ')}
);

int wallMask(ivec2 p, int mode) {
  int cls = groundClassAt(p);
  vec4 attr = groundAttrAt(p);
  uint id = unpackId(groundIdAt(p));
  int style = wallRowFor(u_kind[cls], attr, cls);
  bool party = mode == OUTLINE && partyWalled(cls, attr, style);
  bool contact = false;
  int outside = 0;
  int foreign = 0;
  int members = 0;
  uint ids[25];
  ivec2 last = textureSize(u_class, 0) - 1;
  // One loop and one set of reads for every kind of wall: the ground's class under a crown, its
  // attributes and its feature.
  for (int i = 0; i < 25; i++) {
    if (i == 9 && !contact) break;
    ivec2 by = WALL_ORDER[i];
    int at = (by.y + 2) * 5 + by.x + 2;
    ivec2 q = clamp(p + by, ivec2(0), last);
    int c = int(texelFetch(u_class, q, 0).r * 255.0 + 0.5);
    bool crown = c == ${classId('tree_crown')};
    if (crown) c = int(texelFetch(u_baseClass, q, 0).r * 255.0 + 0.5);
    vec4 a = crown ? texelFetch(u_baseAttr, q, 0) : texelFetch(u_attr, q, 0);
    uint fid = unpackId(crown ? texelFetch(u_baseId, q, 0) : texelFetch(u_id, q, 0));
    bool other = fid != id;
    bool through = maskBit(u_seeThrough, c) == 1;
    bool member = party && roofBuilding(c) && a.r == attr.r && wallRowFor(u_kind[c], a, c) == style;
    bool curb = (int(a.g * 255.0 + 0.5) & ${Flags.sidewalk}) != 0 || (maskBit(u_roadMask, c) == 0 && !through);
    if (mode == CURBS ? curb : other && !through) outside |= 1 << at;
    if (!member && !through) foreign |= 1 << at;
    if (member) {
      members |= 1 << at;
      contact = contact || (other && i < 9 && (by.x == 0 || by.y == 0));
    }
    ids[at] = fid;
  }
  return contact ? partyWallMask(members, foreign, ids) : joinMask(outside, 12);
}

int imod(int a, int n) {
  return ((a % n) + n) % n;
}

// A road's glyph from the neighbours it joins (glyphs/select.ts roadVariant).
int roadJoins(ivec2 p, int classes) {
  bool ground = (classes & u_roadMask) != 0;
  int sides = 0;
  bool rising = false;
  bool falling = false;
  for (int i = 0; i < 8; i++) {
    ivec2 q = p + (i < 4 ? sideStep(i) : cornerStep(i - 4));
    if (maskBit(classes, ground ? groundClassAt(q) : classAt(q)) == 0) continue;
    if (i < 4) sides |= 1 << i;
    else if (i < 6) rising = true;
    else falling = true;
  }
  return sides != 0 ? sides : rising ? ${RISING} : falling ? ${FALLING} : 0;
}

bool isWater(ivec2 p) {
  return u_kind[classAt(p)] == ${kindCodes.water};
}

// Open water's drifting crests (glyphs/select.ts waterVariant).
int waterRipple(ivec2 w) {
  int period = ${WATER_RIPPLE.period};
  uint row = cellHash(ivec2(w.y, ${WATER_RIPPLE.salt}));
  float speed = (row & 1u) == 0u ? ${float(WATER_RIPPLE.speeds[0])} : ${float(WATER_RIPPLE.speeds[1])};
  int shifted = w.x + int((row >> 8u) % uint(period));
  int base = imod(shifted, period);
  float pos = float(base) - u_time * speed;
  float cycles = floor(pos / float(period));
  float along = pos - cycles * float(period);
  int slot = (shifted - base) / period + int(cycles);
  return along < ${float(WATER_RIPPLE.crest)} && (cellHash(ivec2(slot, w.y)) & 3u) != 0u ? 1 : 0;
}

// Thin water drawn as a stroke (glyphs/select.ts waterStrokeVariant), or -1 to animate.
int waterStroke(ivec2 p, ivec2 w) {
  bool horizontal = false;
  bool vertical = false;
  bool rising = false;
  bool falling = false;
  for (int i = 0; i < 8; i++) {
    if (!isWater(p + (i < 4 ? sideStep(i) : cornerStep(i - 4)))) continue;
    if (i >= 6) falling = true;
    else if (i >= 4) rising = true;
    else if ((i & 1) == 0) vertical = true;
    else horizontal = true;
  }
  if (vertical && !horizontal) return ${WaterStroke.vertical} + imod(w.y, 2);
  if (vertical || horizontal) return -1;
  return rising ? ${WaterStroke.rising} : falling ? ${WaterStroke.falling} : -1;
}

// How far a water cell is from its bank (glyphs/select.ts waterDepth).
float waterDepthAt(ivec2 p) {
  bool across = isWater(p + ivec2(1, 0)) || isWater(p + ivec2(-1, 0));
  bool down = isWater(p + ivec2(0, 1)) || isWater(p + ivec2(0, -1));
  if (!across || !down) return ${float(WATER_DEPTH.thin)};
  const ivec2 rings[${WATER_DEPTH.rings.length}] = ivec2[${WATER_DEPTH.rings.length}](${WATER_DEPTH.rings
    .map(([x, y]) => `ivec2(${x}, ${y})`)
    .join(', ')});
  for (int ring = 0; ring < ${WATER_DEPTH.rings.length}; ring++) {
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        if ((dx != 0 || dy != 0) && !isWater(p + ivec2(dx, dy) * rings[ring]))
          return float(ring) / ${float(WATER_DEPTH.rings.length)};
      }
    }
  }
  return 1.0;
}

// The height standing in a cell that casts a shadow: buildings, trees and their crowns (not
// terrain, whose height byte is its band).
float castsAt(ivec2 q) {
  q = clamp(q, ivec2(0), textureSize(u_class, 0) - 1);
  int k = u_kind[classAt(q)];
  bool standing = ${STANDING_KINDS.map((kind) => `k == ${kind}`).join(' || ')};
  if (!standing) return 0.0;
  vec4 attr = texelFetch(u_attr, q, 0);
  return k == ${kindCodes.foliage} ? crownCastHeight(attr.r * 255.0, attr.a) : attr.r * 255.0;
}

// How much of the cell is in shadow, 0–1 (glyphs/select.ts shadowAmount): three rays toward the
// sun, each taking its strongest blocker over the near cells and, at a low sun, a few far ones.
// x for the cell as it stands (self tall), y for the ground there, from the same samples.
vec2 shadowAmount(ivec2 p, float self) {
  if (u_sun.z <= 0.0) return vec2(0.0);
  float nearEnd = ${float(SHADOW.steps)} * u_cellMeters.x;
  float farEnd = min(${float(SHADOW.reach)}, ${float(SHADOW.tall)} / u_sun.z);
  vec2 sum = vec2(0.0);
  for (int side = -1; side <= 1; side++) {
    vec2 across = u_sunSide * float(side);
    vec2 ray = vec2(0.0);
    for (int i = 1; i <= ${SHADOW.steps + SHADOW.farSteps}; i++) {
      float d = i <= ${SHADOW.steps} ? float(i) * u_cellMeters.x
        : nearEnd + (farEnd - nearEnd) * float(i - ${SHADOW.steps}) / ${float(SHADOW.farSteps)};
      if (i > ${SHADOW.steps} && farEnd <= nearEnd) break;
      if (d > ${float(SHADOW.reach)}) {
        if (i <= ${SHADOW.steps}) continue;
        break;
      }
      float h = castsAt(p + ivec2(floor(u_sunStep * d + across + 0.5)));
      // Only something taller casts on the cell: one roof's cells never shade each other.
      vec2 above = vec2(h - self, h) - d * u_sun.z;
      vec2 fade = smoothstep(vec2(${float(-SHADOW.soft)}), vec2(${float(SHADOW.soft)}), above);
      ray = max(ray, vec2(h > self ? fade.x : 0.0, h > 0.0 ? fade.y : 0.0));
    }
    sum += ray;
  }
  return sum / 3.0;
}

// Ground at the foot of something tall, 0–1 (glyphs/select.ts contactShade, as ground).
float contactShade(ivec2 p) {
  float near = 0.0;
  float far = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      ivec2 d = ivec2(dx, dy);
      if (castsAt(p + d) >= ${float(SHADOW.aoRise)}) near += 1.0;
      if (castsAt(p + 2 * d) >= ${float(SHADOW.aoRise)}) far += 1.0;
    }
  }
  return (near + 0.5 * far) / 8.0 * ${float(SHADOW.ao)};
}

// A streetlight pool's share of grass ink at the cell's centre (glyphs/select.ts lampInk), lit by
// the same gates as the glyph pass's pool. Brake glow lights roads only.
float lampInk(ivec2 p) {
  if (lamps() * u_lampShow <= 0.0) return 0.0;
  vec4 t = texelFetch(u_light, p, 0);
  int g = int(t.g * 255.0 + 0.5);
  bool brakeGlow = (g & 7) == ${LampState.beam} && (g >> 3) == ${BRAKE_GLOW.seed};
  if (t.a <= 0.5 || brakeGlow) return 0.0;
  float clock = (g & 7) == ${LampState.candle} ? effectTime(p, 1) : u_lifeTime;
  float lit = lampOn(g, clock, vec2(p) + 0.5) * switchedOn(g) * u_lampShow;
  // The filtered pool at the cell's own centre is its texel's.
  return clamp(t.r * lit * ${float(LIGHT_INK.lampGain)}, 0.0, 1.0);
}

// The light grass ink follows (glyphs/select.ts densityLight): sun, shade and cloud by day, the
// streetlights by night; neutral with shadows off.
float densityLight(ivec2 p, float light) {
  if (!u_shadows) return ${float(LIGHT_INK.neutral)};
  float day = clamp(u_daylight, 0.0, 1.0);
  float sun = day > 0.0 ? light * cloudAt(vec2(p) + 0.5) : 0.0;
  float lamp = day < 1.0 ? lampInk(p) : 0.0;
  return clamp(mix(lamp, sun, day), 0.0, 1.0);
}

// The cell's light texel (glyphs/select.ts shadeTexel): x the ground's, y its own; 1 with shadows
// off. z is the light grass ink follows, whoever draws the shadows.
vec3 cellLight(ivec2 p, float self, bool roof) {
  if (!u_shadows) return vec3(1.0);
  vec2 shadow = shadowAmount(p, self);
  float contact = contactShade(p);
  float ground = (1.0 - ${float(SHADOW.dark)} * shadow.y) * (1.0 - contact);
  float own = self > 0.0 ? 1.0 - ${float(SHADOW.dark)} * shadow.x : ground;
  return vec3(mix(vec2(1.0), vec2(ground, own), vec2(u_cellShade, self > 0.0 && !roof ? 1.0 : u_cellShade)), own);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int cls = classAt(p);
  int kind = u_kind[cls];
  float self = castsAt(p);
  vec3 lit = cellLight(p, self, kind == ${kindCodes.building});
  vec2 shade = lit.xy;
  float light = lit.z;
  // Without the water detail, blue stays 1 and the glyph pass doesn't read it.
  o_shade = vec4(shade, !u_waterDepth ? 1.0 : kind == ${kindCodes.water} ? waterDepthAt(p) : 0.0, 1.0);
  // Every branch below only picks the glyph's place in the table; the last lines write the cell.
  // One call site for each helper too: ANGLE D3D11's compiler inlines every call and flattens
  // every early return, and a second copy of the edge or the wall costs seconds of its time.
  bool empty = cls == 0 || kind == 0;
  vec4 id = empty ? vec4(0.0) : idAt(p);
  if (!empty) {
    g_state = stateOf(unpackId(id));
    g_bg = fillClass(cls);
    g_cls = cls;
  }

  ivec2 w = u_origin + p;
  vec4 attr = texelFetch(u_attr, p, 0);
  int variant = int(attr.b * 255.0 + 0.5);
  int flags = int(attr.g * 255.0 + 0.5);

  bool road = maskBit(u_roadMask, cls) == 1;
  bool strip = road && u_zoom >= ${float(ROAD_AREA_ZOOM)};
  int wallRow = empty || strip ? -1 : wallRowFor(kind, attr, cls);
  // On the fine steps the outline is a sub-cell rim, so only a shopfront's awning needs the mask.
  bool shopfront = u_awnings && kind == ${kindCodes.building} && (flags & ${Flags.frontage}) != 0;
  bool outlined = wallRow >= 0 && (!u_fine || shopfront);
  int wall = !empty && (strip || outlined) ? wallMask(p, strip ? CURBS : OUTLINE) : -1;

  // An area's edge at a sixth of a cell. An empty cell may still hold part of one; its light is
  // the ground's. Crown edges come before road curbs and roof walls, including centers outside
  // the crown; any other area's own wall comes before its edge.
  bool edgeFirst = empty || road || isBuilding(cls) || (u_pavingVisible && !isArea(cls) && belowPavingOverride(cls, attr));
  bool edge = (edgeFirst || (isArea(cls) && (wall < 0 || u_fine))) && subcellEdge(p, empty ? 0 : cls, id);

  // Outlines at close zoom (glyphs/select.ts wallStyle): a shopfront's awning, or the wall. On
  // the fine steps the sub-cell rim above is the outline; the cell keeps its interior.
  int side = !edge && !strip && wall >= 0 && shopfront ? awningSide(p, id) : -1;
  if (edge || empty) {
    // The sextant, or nothing.
  } else if (strip) {
    // Carriageways at Place level: strips with curbs, blank road surface inside.
    if (wall >= 0) {
      g_at = ivec2(wall, ${WALL_SINGLE_ROW});
    } else if ((flags & ${Flags.crossing}) != 0) {
      int axis = variant & 31;
      bool vertical = axis < 8 || axis >= 24;
      int marking = variant >> 6;
      if (marking == ${Marking.crosswalk}) {
        int parity = vertical ? w.y : w.x;
        bool stripe = min(u_cellMeters.x, u_cellMeters.y) >= 1.2 || (parity & 1) == 0;
        if (stripe) g_at = ivec2(vertical ? 10 : 5, ${WALL_DOUBLE_ROW});
      } else if (marking == ${Marking.stop}) {
        g_at = ivec2(vertical ? 10 : 5, ${WALL_SINGLE_ROW});
      } else if (marking == ${Marking.arrow}) {
        float theta = float(variant & 63) * ${(2 * Math.PI) / 64};
        float angle = atan(sin(theta), cos(theta) / u_cellAspect);
        int bin = imod(int(floor(angle / ${Math.PI / 4} + 0.5)), 8);
        g_at = ivec2(${ARROW_VARIANT} + bin, ${ROOF_ROW});
      }
    }
  } else if (side >= 0) {
    int shape = side == 0 ? 3 : side == 1 ? 42 : side == 2 ? 48 : 21;
    int shopKind = ((flags & ${Flags.frontageLow}) != 0 ? 1 : 0) + ((flags & ${Flags.frontageHigh}) != 0 ? 2 : 0);
    int code = 1 + shopKind * 2 + ((side == 0 || side == 2 ? w.x : w.y) & 1);
    g_wind = code & 3;
    g_tone = code >> 2;
    g_at = ivec2(shape % 32, ${SEXTANT_ROW} + shape / 32);
  } else if (wall >= 0 && !u_fine) {
    g_at = ivec2(wall, wallRow);
  } else if (kind != ${kindCodes.foliage} && (flags & ${Flags.sidewalk}) != 0 && u_zoom >= ${float(ROAD_AREA_ZOOM)}) {
    // Crown gb attributes encode the local surface, rather than feature flags.
    g_at = ivec2(0, ${classId('path')});
  } else {
    g_at = ivec2(0, cls);
    // The wind where it blows on this cell: what grows low reads the front as it passes, trees a
    // little later (glyphs/select.ts windFront, treeFront).
    bool low = kind == ${kindCodes.grass} || kind == ${kindCodes.planting} || kind == ${kindCodes.crop};
    bool tree = kind == ${kindCodes.canopy} || kind == ${kindCodes.foliage};
    vec2 front = vec2(0.0);
    vec2 dir = u_windDir;
    if (u_wind > 0.0 && (low || tree || kind == ${kindCodes.water}))
      front = u_wind * windFront(w, tree ? u_time - ${float(TREE_WIND.lag)} : u_time);
    if (low || tree) front.x = combineWind(front.x, u_windDir, vec2(p), dir);
    int v = 0;
    int tone = 0;
    if (kind == ${kindCodes.road}) {
      v = roadJoins(p, u_connect[cls]);
    } else if (kind == ${kindCodes.water}) {
      v = u_count[cls] >= ${WATER_STROKE_GLYPHS} ? waterStroke(p, w) : -1;
      // A gust ruffles the water in its bands (glyphs/select.ts waterVariant); else its crests drift.
      if (v < 0) {
        v = front.x >= ${float(GUST_STEPS[0])} ? (front.x >= ${float(GUST_STEPS[1])} ? 0 : 1)
          : waterRipple(w);
      }
    } else if (kind == ${kindCodes.building}) {
      float height = attr.r * 255.0;
      v = ${BUILDING_STEPS.map((limit, i) => `height < ${float(limit)} ? ${i} : `).join('')}${BUILDING_STEPS.length};
      if (partySeam(p, cls, attr)) v = max(0, v - 1);
      // Roofs from above (glyphs/select.ts roofVariant): the ridge, and lit and shaded slopes;
      // flat roofs are solid. The ridge angle is in the variant byte.
      if (height > 0.0 && u_zoom >= ${float(ROOF_ZOOM)}) {
        int roof = int(attr.a * 255.0 + 0.5);
        float theta = float(variant) / 255.0 * ${Math.PI};
        vec2 along = vec2(cos(theta), sin(theta));
        bool end = roof == ${RoofCode.endPos} || roof == ${RoofCode.endNeg};
        if (roof == ${RoofCode.ridge} || roof == ${RoofCode.hipPos} || roof == ${RoofCode.hipNeg}) {
          float phi = atan(along.y / u_cellAspect, along.x);
          int bin = int(floor(phi / ${Math.PI / 4} + 0.5)) % 4;
          v = ${RIDGE_VARIANT} + bin;
          g_at.y = ${ROOF_ROW};
        } else if (end || roof == ${RoofCode.sidePos} || roof == ${RoofCode.sideNeg}) {
          // Without a ridge (flat roofs, landmark parts) the height ramp stays.
          float lit = dot(end ? along : vec2(-along.y, along.x), sunDir());
          if (roof == ${RoofCode.sideNeg} || roof == ${RoofCode.endNeg}) lit = -lit;
          if (lit > 0.25) v = 2;
          else if (lit < -0.25) v = 1;
        }
      }
    } else if (kind == ${kindCodes.variant}) {
      if (cls == ${classId('furniture')} && variant >= 9 && variant <= 11) {
        int code = 1 + (variant - 9) * 2;
        g_wind = code & 3;
        tone = code >> 2;
      }
      v = variant;
    } else if (kind == ${kindCodes.ramp}) {
      v = max(int(attr.r * 255.0 + 0.5) - 1, 0);
    } else if (kind == ${kindCodes.diagonal}) {
      v = imod(w.x + w.y, u_count[cls]);
    } else if (kind == ${kindCodes.rows}) {
      v = imod(w.y, u_count[cls]);
    } else if (kind == ${kindCodes.scatter}) {
      v = int(cellHash(w) % uint(u_count[cls]));
    } else if (kind == ${kindCodes.grass} || kind == ${kindCodes.planting}) {
      // Wind (glyphs/select.ts grassCell): tufts at rest, tinted by patch; blades lean and lighten
      // by wind level in a gust and lift again in its wake.
      v = grassVariant(w, front.x, dir, densityLight(p, light), kind == ${kindCodes.planting}, tone);
      g_wind = windLevel(front.x, front.y);
    } else if (kind == ${kindCodes.crop}) {
      // Fields in the wind (glyphs/select.ts cropVariant); ripe patches are straw.
      v = cropCell(w, front.x, dir, u_cropStage, u_cropProgress, u_time, tone);
      if (u_cropStage < 0 || u_cropStage == CROP_GROWING || u_cropStage == CROP_RIPE || u_cropStage == CROP_TRANSPLANTED)
        g_wind = windLevel(front.x, front.y);
    } else if (kind == ${kindCodes.canopy}) {
      // Woods in the wind (glyphs/select.ts canopyCell): crowns creep downwind and flutter; their
      // sunny side is lit and the far side shaded.
      v = canopyVariant(w, variant, front.x, u_time, sunDir(), dir, tone);
    } else if (kind == ${kindCodes.foliage}) {
      // Crown lighting is applied across its rounded surface in the glyph pass.
      bool rim = false;
      for (int i = 0; i < 4; i++) rim = rim || classAt(p + sideStep(i)) != cls;
      v = foliageVariant(w, u_time, front.x, rim, attr.gb * 2.0 - 1.0, int(attr.a * 255.0 + 0.5) & 3, sunDir());
      tone = crownIsDry(unpackId(id)) ? ${Tone.dry} : ${Tone.none};
    }
    if (kind != ${kindCodes.road} && kind != ${kindCodes.water} && kind != ${kindCodes.building})
      v = clamp(v, 0, max(u_count[cls] - 1, 0));
    g_tone = tone;
    g_at.x = v;
  }
  vec2 glyph = g_at.x < 0 ? vec2(0.0) : texelFetch(u_table, g_at, 0).rg;
  float state = g_state + (self > 0.0 ? ${STANDING_STATE}.0 : 0.0)
    + float((g_wind << ${WIND_SHIFT}) + (g_tone << ${TONE_SHIFT}));
  o_glyph = vec4(glyph.x, float(g_cls + (int(glyph.y * 255.0 + 0.5) << 6)) / 255.0, state / 255.0, float(g_bg) / 255.0);
}
`;

/** Replace the body of the GLSL function that starts with `signature` by `body`. */
export function stubbed(source: string, signature: string, body: string): string {
  // The production build drops the spaces around punctuation (strip-glsl-loader.cjs).
  const tokens = signature.match(/\w+|[^\w\s]/g) ?? [];
  const pattern = tokens
    .map((token, i) =>
      /\w/.test(token)
        ? token + (/\w/.test(tokens[i + 1] ?? '') ? '\\s+' : '\\s*')
        : `\\${token}\\s*`,
    )
    .join('');
  const start = source.search(new RegExp(pattern));
  if (start < 0) throw new Error(`select shader: no function ${signature}`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0)
      return `${source.slice(0, open)}{ ${body} }${source.slice(i + 1)}`;
  }
  throw new Error(`select shader: unbalanced ${signature}`);
}

/**
 * The select pass without its three costliest blocks to compile: shadows and contact shade,
 * party walls (buildings keep their own outlines), and water depth. Everything else, and every
 * texel it writes, is the full shader's, so the same passes draw it. It links in a fraction of
 * the full program's time on ANGLE D3D11 and stands in for it until that one is ready
 * (gpu-context.ts).
 */
export const selectLiteFragment = [
  ['vec2 shadowAmount(ivec2 p, float self)', 'return vec2(0.0);'],
  ['float contactShade(ivec2 p)', 'return 0.0;'],
  ['float waterDepthAt(ivec2 p)', 'return 0.0;'],
  ['bool partyWalled(int cls, vec4 attr, int style)', 'return false;'],
  ['bool partySeam(ivec2 p, int cls, vec4 attr)', 'return false;'],
].reduce(
  (source, [signature, body]) => stubbed(source, signature!, body!),
  selectFragment
    .replace(/uniform bool u_shadows;/, 'const bool u_shadows = false;')
    .replace(/uniform bool u_waterDepth;/, 'const bool u_waterDepth = false;'),
);
