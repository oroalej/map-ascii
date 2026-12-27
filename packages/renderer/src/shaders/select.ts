/**
 * Select pass: per cell, pick the glyph from the class, its neighbors, and the world position.
 * It mirrors `glyphs/select.ts` (the unit-tested CPU version). It writes (RGBA8): glyph atlas
 * index, class id, the cell's state (picking.ts `cellState`: hover, highlighted, selected; plus
 * `EDGE_STATE` for a sub-cell edge, and vegetation's wind level and tone; see glyphs/select.ts),
 * and the class whose fill is the cell's background. The light in a cell is drawn before it, by a
 * program of its own (cell-light.ts).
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
  ARROW_ROW,
  ARROW_VARIANT,
  RISING,
  ROAD_AREA_ZOOM,
  Dir,
  SEXTANT_ROW,
  SUB,
  WALL_DOUBLE_ROW,
  WALL_SINGLE_ROW,
  WATER_RIPPLE,
  WATER_STROKE_GLYPHS,
  WaterStroke,
} from '../glyphs/select';
import { castsAtGlsl } from './cell-light';
import { float } from './float';
import { cellHashGlsl } from './hash';
import { vegetationGlsl } from './vegetation';
import { cloudGlsl, cloudUniformsGlsl, lampGlsl } from './glyph';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { LampState } from '../life/lights';
import { BRAKE_GLOW } from '../life/lamps';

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
uniform sampler2D u_lit;          // the cells' light (cell-light.ts); its alpha is what grass ink follows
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
uniform vec2 u_cellMeters;        // a cell's width and height in meters (flat views)
// The frame's lighting, as the glyph pass gets it (passes.ts frameLighting): grass ink follows it.
uniform float u_daylight;
uniform float u_lampDay;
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
  if (cls == ${classId('paving')} && attr.b > 0.0 && u_zoom >= ${float(OUTLINE_ZOOM.site)}) return ${WALL_SINGLE_ROW};
  // Low stone edges keep an outline even when their height rounds to zero in the byte buffer.
  if (kind == ${kindCodes.seating} && u_zoom >= ${float(OUTLINE_ZOOM.site)}) return ${WALL_SINGLE_ROW};
  // Crown gb attributes encode the local surface, rather than feature flags.
  if (kind == ${kindCodes.foliage}) return -1;
  int flags = int(attr.g * 255.0 + 0.5);
  if ((flags & ${Flags.landmark}) != 0 && u_zoom >= ${float(OUTLINE_ZOOM.landmark)}) {
    // Buildings are outlined by their own drawing (drawings/roofs.ts).
    if (kind != ${kindCodes.building}) return ${WALL_SINGLE_ROW};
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
int wallMask(ivec2 p, bool curbs) {
  uint id = unpackId(groundIdAt(p));
  ivec2 last = textureSize(u_class, 0) - 1;
  // What is outside of the 3x3, a bit each: 1 NW, 2 N, 4 NE, 8 W, 32 E, 64 SW, 128 S, 256 SE.
  int o = 0;
  for (int i = 0; i < 9; i++) {
    ivec2 q = clamp(p + ivec2(i % 3, i / 3) - 1, ivec2(0), last);
    int c = int(texelFetch(u_class, q, 0).r * 255.0 + 0.5);
    bool crown = c == ${classId('tree_crown')};
    if (crown) c = int(texelFetch(u_baseClass, q, 0).r * 255.0 + 0.5);
    vec4 a = crown ? texelFetch(u_baseAttr, q, 0) : texelFetch(u_attr, q, 0);
    bool other = unpackId(crown ? texelFetch(u_baseId, q, 0) : texelFetch(u_id, q, 0)) != id;
    bool through = maskBit(u_seeThrough, c) == 1;
    bool curb = (int(a.g * 255.0 + 0.5) & ${Flags.sidewalk}) != 0 || (maskBit(u_roadMask, c) == 0 && !through);
    if (curbs ? curb : other && !through) o |= 1 << i;
  }
  if ((o & 495) == 0) return -1;
  return ((o & 2) == 0 && (o & 45) != 0 ? ${Dir.N} : 0)
    | ((o & 32) == 0 && (o & 390) != 0 ? ${Dir.E} : 0)
    | ((o & 128) == 0 && (o & 360) != 0 ? ${Dir.S} : 0)
    | ((o & 8) == 0 && (o & 195) != 0 ? ${Dir.W} : 0);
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

${castsAtGlsl}

// A streetlight pool's share of grass ink at the cell's centre (glyphs/select.ts lampInk), lit by
// the same gates as the glyph pass's pool. Brake glow lights roads only.
float lampInk(ivec2 p) {
  if (lamps() * u_lampShow <= 0.0) return 0.0;
  vec4 t = texelFetch(u_light, p, 0);
  int g = int(t.g * 255.0 + 0.5);
  bool brakeGlow = (g & 7) == ${LampState.beam} && (g >> 3) == ${BRAKE_GLOW.seed};
  if (t.a <= 0.5 || brakeGlow) return 0.0;
  float clock = (g & 7) == ${LampState.candle} ? effectTime(p) : u_lifeTime;
  float lit = lampOn(g, clock, vec2(p) + 0.5) * switchedOn(g) * u_lampShow;
  // The filtered pool at the cell's own centre is its texel's.
  return clamp(t.r * lit * ${float(LIGHT_INK.lampGain)}, 0.0, 1.0);
}

// The light grass ink follows (glyphs/select.ts densityLight): sun, shade and cloud by day, the
// streetlights by night; neutral with shadows off.
float densityLight(ivec2 p) {
  if (!u_shadows) return ${float(LIGHT_INK.neutral)};
  float day = clamp(u_daylight, 0.0, 1.0);
  float sun = day > 0.0 ? texelFetch(u_lit, p, 0).a * cloudAt(vec2(p) + 0.5) : 0.0;
  float lamp = u_lampDay < 1.0 ? lampInk(p) : 0.0;
  // Under a dark sky the lamps show by day too.
  return clamp(max(mix(lamp, sun, day), lamp * (1.0 - u_lampDay)), 0.0, 1.0);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int cls = classAt(p);
  int kind = u_kind[cls];
  float self = castsAt(p);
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
  // On the fine steps the outline is a sub-cell rim.
  int wall = !empty && (strip || (wallRow >= 0 && !u_fine)) ? wallMask(p, strip) : -1;

  // An area's edge at a sixth of a cell. An empty cell may still hold part of one; its light is
  // the ground's. Crown edges come before road curbs and roof walls, including centers outside
  // the crown; any other area's own wall comes before its edge.
  bool edgeFirst = empty || road || isBuilding(cls) || (u_pavingVisible && !isArea(cls) && belowPavingOverride(cls, attr));
  bool edge = (edgeFirst || (isArea(cls) && (wall < 0 || u_fine))) && subcellEdge(p, empty ? 0 : cls, id);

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
        g_at = ivec2(${ARROW_VARIANT} + bin, ${ARROW_ROW});
      }
    }
  } else if (wall >= 0) {
    // An outline at close zoom (glyphs/select.ts wallStyle).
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
      v = grassVariant(w, front.x, dir, densityLight(p), kind == ${kindCodes.planting}, tone);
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
      v = foliageVariant(w, u_time, front.x, rim, attr.gb * 2.0 - 1.0, sunDir());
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
