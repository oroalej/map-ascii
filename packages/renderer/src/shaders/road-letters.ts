/**
 * What a street is made of (road-letters.ts): rows of characters set along the street itself, as
 * its aggregate, over slabs, patches, cracks and ironwork. Drawn from the same records as the
 * ribbons, into a target of its own, only when the view changes; the ribbons' composite
 * (shaders/roads.ts) lights and colors it every frame.
 *
 * Red is a character's ink, green the surface's tone (a half is plain), blue ironwork, and alpha
 * the kerb's paint. Depth settles overlaps: the greater street runs on through a junction, and a
 * street's inside covers any kerb.
 */
import { RoadRank, RoadShape, ROAD_CODE } from '../raster/road-records';
import { cellHashGlsl } from './hash';
import { INK_COLUMNS, INK_ROWS, INK_SETS, inkStart } from './ink';
import { ROAD_LOOK, roadDistanceGlsl } from './roads';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** A row's height to a character's width. */
export const ROAD_ROW = 1.15;
/** The kerb's paint in the target's alpha: none, a dark band, a bright one. */
export const KERB_PAINT = { none: 0, dark: 0.5, bright: 1 } as const;

export const roadLettersFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_at;
flat in float v_length;
flat in vec2 v_half;
flat in int v_code;
flat in vec3 v_paint;
uniform float u_perMeter;
uniform float u_dpr;
uniform vec3 u_wide;       // a character's width at the two sizes on screen, m; 0-1: the second's share
uniform vec2 u_lod;        // the atlas level for each
uniform sampler2D u_atlas;
uniform sampler2D u_road;  // the ribbons, for where the streets' joined edge is
uniform float u_outside;
uniform float u_scale;
out vec4 o_road;
${cellHashGlsl}
${roadDistanceGlsl}

float covered(float d) { return clamp(d + 0.5, 0.0, 1.0); }
float part(uint h, int by) { return float((h >> uint(by)) & 255u) / 255.0; }
float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = p - vec2(i);
  f = f * f * (3.0 - 2.0 * f);
  vec4 c;
  for (int k = 0; k < 4; k++) c[k] = part(cellHash(i + ivec2(k & 1, k >> 1)), 8);
  return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
}

void main() {
  int shape = v_code & 7;
  if (shape > ${RoadShape.corner}) discard;
  int rank = (v_code >> ${ROAD_CODE.rank}) & 3;
  float x = v_at.x;
  float wide = mix(v_half.x, v_half.y, clamp(x / max(v_length, 1e-3), 0.0, 1.0));
  bool street = shape == ${RoadShape.carriageway};
  float beyond = x - clamp(x, 0.0, v_length);
  float d;
  if (street) d = wide - length(vec2(beyond, v_at.y));
  else {
    float slope = wide / v_length, flat_ = sqrt(max(0.0, 1.0 - slope * slope));
    d = abs(v_at.y) * slope <= (v_length - x) * flat_ ? length(vec2(v_length - x, v_at.y)) - wide : -1e4;
  }
  float kerb = clamp(${float(ROAD_LOOK.kerb[0])} * u_perMeter, ${float(ROAD_LOOK.kerb[1])} * u_dpr, ${float(ROAD_LOOK.kerb[2])} * u_dpr) + 1.0;
  if (d < -kerb) discard;
  float detail = smoothstep(3.5, 8.0, u_perMeter / u_dpr);
  // Along the street and across it, m.
  vec2 at = vec2(v_paint.x + x / u_perMeter, v_at.y / u_perMeter);
  float half_ = wide / u_perMeter;
  if (d < 0.0 || !street) {
    // Painted in bands a meter long on the streets that carry traffic; a corner's follow its arc.
    float run = street ? at.x : atan(v_at.y, v_length - x) * half_;
    bool painted = rank >= ${RoadRank.mid} && detail > 0.0;
    o_road = vec4(0.0, 0.5, 0.0, d >= 0.0 || !painted ? ${float(KERB_PAINT.none)} : fract(run * 0.5) < 0.5 ? ${float(KERB_PAINT.dark)} : ${float(KERB_PAINT.bright)});
    gl_FragDepth = d < 0.0 ? 0.98 : 0.95;
    return;
  }
  gl_FragDepth = 0.8 - 0.2 * float(rank) + (beyond == 0.0 ? 0.0 : 0.1);

  float hair = max(0.035 * u_perMeter, 0.45 * u_dpr);
  float tone = 0.5, rough = 0.0, iron = 0.0;
  uint salt = uint(int(half_ * 37.0));
  float side = at.y < 0.0 ? 0.0 : 1.0;
  if (rank == ${RoadRank.minor}) {
    // Concrete, poured in slabs with a joint down the middle.
    float slab = at.x / 4.5;
    float joint = min(abs(fract(slab + 0.5) - 0.5) * 4.5, half_ > 1.8 ? abs(at.y) : 9.0) * u_perMeter;
    tone += (part(cellHash(ivec2(floor(slab), side) + int(salt)), 0) - 0.5) * 0.2 - 0.26 * covered(hair - joint) * detail;
  } else if (rank >= ${RoadRank.mid}) {
    // Asphalt, cut open and filled again here and there, darker.
    float plot = floor(at.x / 11.0);
    uint h = cellHash(ivec2(plot, side) + int(salt));
    vec2 size = vec2(1.5 + 3.5 * part(h, 0), min(0.5 + 1.1 * part(h, 8), half_ * 0.42));
    vec2 from = abs(vec2(at.x - (plot + 0.5) * 11.0, abs(at.y) - half_ * 0.5)) - size;
    float in_ = -max(from.x, from.y) * u_perMeter;
    if (part(h, 16) < 0.34) {
      float cut = covered(in_);
      rough = 0.35 * cut;
      tone -= (0.13 * cut + 0.12 * covered(hair - abs(in_))) * (0.4 + 0.6 * detail);
    }
  } else tone += (noise(at * vec2(0.5, 1.3)) - 0.5) * 0.18;
  if (detail > 0.0) {
    // Cracks, wandering, where the surface is worn.
    float tired = smoothstep(0.55, 0.75, noise(at * 0.09 + 31.0));
    float vein = abs(noise(at * vec2(0.45, 0.8) + 7.0) - 0.5) * 1.6 * u_perMeter;
    tone -= 0.2 * tired * detail * covered(hair * 0.8 - vein);
    // A manhole's lid in one lane, and a grate against the kerb.
    float reach = floor(at.x / 37.0);
    uint h = cellHash(ivec2(reach, 5) + int(salt));
    vec2 lid = at - vec2((reach + 0.2 + 0.6 * part(h, 0)) * 37.0, (part(h, 8) < 0.5 ? -0.5 : 0.5) * half_);
    float ring = (0.4 - length(lid)) * u_perMeter;
    if (ring > -1.0 && half_ > 1.8 && rank > 0) {
      iron = covered(ring) * detail;
      float checker = max(abs(fract(lid.x * 6.0) - 0.5), abs(fract(lid.y * 6.0) - 0.5)) * 2.0;
      tone = mix(tone, ring < 0.07 * u_perMeter ? 0.2 : 0.35 + 0.4 * checker, iron);
    }
    reach = floor(at.x / 19.0);
    vec2 grate = abs(vec2(at.x - (reach + 0.5) * 19.0, abs(at.y) - half_ + 0.34)) - vec2(0.55, 0.22);
    float in_ = -max(grate.x, grate.y) * u_perMeter;
    // None in the mouth of a side street.
    float edge = unpackInside(texelFetch(u_road, ivec2(gl_FragCoord.xy), 0).r);
    if (in_ > -1.0 && edge < d + 0.4 * u_perMeter && rank >= ${RoadRank.mid}) {
      iron = covered(in_) * detail;
      tone = mix(tone, abs(fract(at.x * 5.0) - 0.5) < 0.24 ? 0.12 : 0.62, iron);
    }
  }

  // The rows run with the street, one on its middle, and read from left to right.
  bool turned = dFdx(v_at.x) < 0.0;
  float ink = 0.0;
  for (int i = 0; i < 2; i++) {
    float share = i == 0 ? 1.0 - u_wide.z : u_wide.z;
    if (share <= 0.0) continue;
    vec2 gap = (i == 0 ? u_wide.x : u_wide.y) * vec2(1.0, ${float(ROAD_ROW)});
    // A street narrower than a row has one of smaller characters, down to half of them.
    float fit = max(v_half.x, v_half.y) / u_perMeter * 2.1 / gap.y;
    if (fit < 0.5) continue;
    fit = min(exp2(floor(log2(fit) * 2.0) * 0.5), 1.0);
    gap *= fit;
    vec2 spot = at / gap + vec2(0.0, 0.5);
    vec2 slot = floor(spot);
    // None hangs over the edge.
    if (abs(slot.y * gap.y) + 0.36 * gap.y > half_) continue;
    vec2 middle = (slot + vec2(0.5, 0.0)) * gap;
    uint h = cellHash(ivec2(slot) + ivec2(int(salt), rank * 977));
    // Coarse by stretches, and between the wheels; polished where they roll.
    float lane = half_ > 4.4 ? half_ * 0.5 : half_;
    float off = abs(abs(fract(abs(middle.y) / lane) - 0.5) * lane - 0.85);
    float polish = half_ > 2.2 ? 1.0 - smoothstep(0.2, 0.6, off) : 0.0;
    float level = 0.12 + 0.62 * noise(middle * vec2(0.14, 0.5) + 3.0) + 0.3 * (part(h, 0) - 0.5) + rough - 0.2 * polish;
    int glyph = ${inkStart.road} + int(clamp(level, 0.0, 0.999) * ${float(INK_SETS.road.length)});
    vec2 inBox = (spot - slot - 0.5) * (turned ? -1.0 : 1.0);
    vec2 uv = clamp(0.5 + inBox * vec2(0.92, 0.84), 0.02, 0.98);
    vec2 place = (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + uv) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0);
    ink += textureLod(u_atlas, place, (i == 0 ? u_lod.x : u_lod.y) - log2(fit)).r * share * (0.6 + 0.4 * part(h, 8)) * (1.0 - 0.3 * polish);
  }
  o_road = vec4(ink * (1.0 - iron), clamp(tone, 0.0, 1.0), iron, 0.0);
}
`;
