/**
 * The light in each cell (`shadeTex`, RGBA8), drawn just before the select pass: red the ground's and
 * green the cell's own, from soft shadows and contact shade (glyphs/select.ts `shadeTexel`), blue the
 * depth of water (`waterDepth`), and alpha the light that grass ink follows (shaders/select.ts
 * `densityLight`).
 *
 * It is a program of its own rather than a second output of the select pass. ANGLE Direct3D11 links a
 * program for its first output alone, and compiles all of it once more, with the page standing still,
 * at the first draw into two (gpu-context.ts): on a PC of 2018 that was a freeze of two seconds.
 */
import { MAX_CLASSES } from '../classes';
import { kindCodes, SHADOW, STANDING_KINDS, WATER_DEPTH } from '../glyphs/select';
import { SKY } from '../life/sky';
import { float } from './float';

/** The height standing in a cell. Needs `classAt`, `u_class`, `u_attr` and `u_kind`. */
export const castsAtGlsl = /* glsl */ `// The height standing in a cell that casts a shadow: buildings, trees and their crowns (not
// terrain, whose height byte is its band).
float castsAt(ivec2 q) {
  q = clamp(q, ivec2(0), textureSize(u_class, 0) - 1);
  int k = u_kind[classAt(q)];
  bool standing = ${STANDING_KINDS.map((kind) => `k == ${kind}`).join(' || ')};
  return standing ? texelFetch(u_attr, q, 0).r * 255.0 : 0.0;
}`;

export const cellLightFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_class;
uniform sampler2D u_attr;
uniform int u_kind[${MAX_CLASSES}];
uniform bool u_shadows;
uniform bool u_waterDepth;        // quality.ts waterDetail
uniform float u_cellShade;        // 0-1: how much of it cells show, on ground and roofs (shadows.ts)
uniform vec3 u_sun;               // toward the sun (x east, y south), tan(altitude); z <= 0: none
uniform vec2 u_cellMeters;        // a cell's width and height in meters (flat views)
uniform vec2 u_sunStep;           // cells per meter toward the sun
uniform vec2 u_sunSide;           // a penumbra ray's offset across the sun line, in cells
uniform float u_cloudCover;

layout(location = 0) out vec4 o_shade;

int classAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_class, 0) - 1);
  return int(texelFetch(u_class, p, 0).r * 255.0 + 0.5);
}

${castsAtGlsl}

bool isWater(ivec2 p) {
  return u_kind[classAt(p)] == ${kindCodes.water};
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

// How much of the cell is in shadow, 0–1 (glyphs/select.ts shadowAmount): three rays toward the
// sun, each taking its strongest blocker over the near cells and, at a low sun, a few far ones.
// x for the cell as it stands (self tall), y for the ground there, from the same samples.
vec2 shadowAmount(ivec2 p, float self) {
  // Under a gray sky nothing has one (life/sky.ts closedSky).
  float sunny = 1.0 - clamp((u_cloudCover - ${float(SKY.maxCover)}) / ${float(1 - SKY.maxCover)}, 0.0, 1.0);
  if (u_sun.z <= 0.0 || sunny <= 0.0) return vec2(0.0);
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
  return sum * sunny / 3.0;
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

// The cell's light (glyphs/select.ts shadeTexel): x the ground's, y its own; 1 with shadows off.
// z is the light grass ink follows, whoever draws the shadows.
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
  int kind = u_kind[classAt(p)];
  vec3 lit = cellLight(p, castsAt(p), kind == ${kindCodes.building});
  // Without the water detail, blue stays 1 and the glyph pass doesn't read it.
  o_shade = vec4(lit.xy, !u_waterDepth ? 1.0 : kind == ${kindCodes.water} ? waterDepthAt(p) : 0.0, lit.z);
}
`;
