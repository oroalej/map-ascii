/**
 * Headlights (drawings/headlights.ts), one fragment a character. `headlight*` puts how strongly they
 * light each character into a small target: red is their light, green the fog that shines in it, blue
 * the glow of tail lamps in that, and alpha what is lit, 64 times `MADE`, and how much of the light is
 * cool, of 63. Blended by MAX, so beams that cross join up, and where a yellow one meets a blue one
 * their colors mix, the blue one's a little more. `litFragment` then goes over the picks: ink in the light is brighter and
 * takes its color, and thin characters give way to heavier ones.
 */
import { classId } from '../../classes';
import { HEAD_TINTS } from '../../life/headlight-looks';
import { HEADLIGHTS, IN_WAY } from '../../life/headlights';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { inkedGlsl } from '../inked';
import { shownGlsl, subAt } from './shown';
import { Ground, placeGlsl } from './streets';

/** The color of fog round a tail lamp. */
const TAIL = [1, 0.24, 0.17] as const;
/** Paint in it: how much more it shines than the road, how soon, and how far from a kerb it is, in rows. */
const PAINT = { gain: 1.6, early: 0.35, kerb: 0.8 } as const;
const vec = (color: readonly number[]) => `vec3(${color.map(float).join(', ')})`;
const MADE = { ground: 1, leaf: 2, wall: 3 } as const;

/** The color of a headlight that is so `cool`, 0-1. */
export const headTintGlsl = /* glsl */ `
vec3 headTint(float cool) {
  float at = clamp(cool, 0.0, 1.0) * 3.0;
  vec3 color = mix(${vec(HEAD_TINTS[0])}, ${vec(HEAD_TINTS[1])}, min(at, 1.0));
  color = mix(color, ${vec(HEAD_TINTS[2])}, clamp(at - 1.0, 0.0, 1.0));
  return mix(color, ${vec(HEAD_TINTS[3])}, clamp(at - 2.0, 0.0, 1.0));
}
`;
/** The same of what `headlightFragment` has left for a character. */
const beamTintGlsl = /* glsl */ `${headTintGlsl}
vec3 beamTint(vec4 beam) {
  return headTint(float(int(beam.a * 255.0 + 0.5) & 63) / 63.0 / max(max(beam.r, beam.g), 0.02));
}
`;

/** Lights whoever moves (shaders/drawings/glide.ts) as the ground under them, in the color of the screens' light too. */
export const beamGlsl = /* glsl */ `
uniform sampler2D u_beams;
uniform float u_beamed;        // 1 while there are any
uniform sampler2D u_wash;      // the colored light of LED screens and lone lamps (screens/)
uniform float u_washed;
${beamTintGlsl}
vec3 inBeam(vec3 color, ivec2 at) {
  vec4 beam = texelFetch(u_beams, at, 0) * u_beamed;
  float lit = max(beam.r, 0.6 * beam.g), peak = max(color.r, max(color.g, color.b));
  vec3 full = mix(color / max(peak, 0.001), beamTint(beam), 0.35 * lit) * pow(peak, 0.35);
  color = max(color, mix(color, full, min(1.4 * lit, 1.0)));
  vec3 wash = texelFetch(u_wash, at, 0).rgb * u_washed;
  float shone = max(wash.r, max(wash.g, wash.b)), own = max(color.r, max(color.g, color.b));
  if (shone < 0.05 || own <= 0.0) return color;
  return mix(color / own, wash / shone, min(0.7 * shone + 0.1, 0.65)) * max(own, 0.3 + 0.7 * shone);
}
`;

export const headlightVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_lamp;   // the middle between its lamps, canvas px, and the way they shine
layout(location = 1) in vec4 a_light;  // how far off that each lamp is, how far they reach, how they widen, m, and how bright
layout(location = 2) in vec4 a_fog;    // the lit fog's length and strength, that round its tail lamps, and how far back those are
layout(location = 3) in vec4 a_look;   // its lamps: how cool, how crisp, and how much its left and its right one shine
layout(location = 4) in mat4 a_ways;   // who is in the way (life/headlights.ts InWay)
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out vec4 v_lamp;
flat out vec4 v_light;
flat out vec4 v_fog;
flat out vec4 v_look;
flat out mat4 v_ways;
void main() {
  v_lamp = a_lamp;
  v_light = a_light;
  v_fog = a_fog;
  v_look = a_look;
  v_ways = a_ways;
  float far = max(a_light.y * step(0.01, a_light.w), a_fog.x * step(0.01, a_fog.y));
  float back = a_fog.z > 0.0 ? a_fog.w + ${float(HEADLIGHTS.tail.far)} : 0.0;
  float wide = max(a_light.x + 1.0 + u_box.x / u_perMeter + far * max(a_light.z + 0.1, ${float(HEADLIGHTS.cone.spread)}), ${float(HEADLIGHTS.tail.far)});
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1), way = a_lamp.zw;
  vec2 out_ = way * mix(-back, far, corner.x) + vec2(-way.y, way.x) * wide * (2.0 * corner.y - 1.0);
  vec2 at = (a_lamp.xy + out_ * u_perMeter + u_offset) / u_box;
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

const LEAVES = ['tree_crown', 'trees', 'tree'] as const;

/** Whether a place is under a roof, which keeps the light off what is behind. */
export const walledGlsl = /* glsl */ `${shownGlsl}
bool walled(vec2 at) {
  int cls = classAt(at);
  return ${LEAVES.map((name) => `cls != ${classId(name)}`).join(' && ')} && roofed(${subAt('at')});
}`;

export const headlightFragment = /* glsl */ `${drawingGlsl}
flat in vec4 v_lamp;
flat in vec4 v_light;
flat in vec4 v_fog;
flat in vec4 v_look;
flat in mat4 v_ways;
${walledGlsl}
// How far into the middle of a light that is so wide, 0-1.
float inside(float off, float wide) { return max(1.0 - off * off / (wide * wide), 0.0); }
// The same of a lamp, whose light a lens cuts off at its edge.
float lamp(float off, float wide) { return min(inside(off, wide) * (1.0 + 2.5 * v_look.y), 1.0); }
void main() {
  vec2 at = middle();
  if (u_tilt.z > 0.0) {
    // Of a building that leans over, its wall is lit, as high up as they shine.
    Seen seen = seenIn(ivec2(gl_FragCoord.xy));
    if (seen.raised > raisedOf(${float(HEADLIGHTS.high)})) discard;
    at -= vec2(seen.by) * u_box;
  }
  vec2 off = (at - v_lamp.xy) / u_perMeter;
  float ahead = dot(off, v_lamp.zw), side = dot(off, vec2(-v_lamp.w, v_lamp.z)), far = max(length(off), 0.001);
  float glow = v_fog.z * inside(length(vec2(ahead + v_fog.w + 0.6, side)), ${float(HEADLIGHTS.tail.far)}) * step(ahead, 0.4 - v_fog.w);
  float light = 0.0, fog = 0.0;
  int made = ${MADE.ground};
  if (ahead > 0.0) {
    // Right at the lamps it is a character wide. Each looks a little outward, so near by the road shows two.
    float least = max(0.5, 0.9 * u_box.x / u_perMeter), wide = least + v_light.z * ahead, apart = v_light.x * (1.0 + 0.12 * ahead);
    light = min(1.2 * v_light.w * pow(max(1.0 - far / v_light.y, 0.0), 0.6 - 0.25 * v_look.y), 1.0) * max(v_look.z * lamp(side + apart, wide), v_look.w * lamp(side - apart, wide));
    // With one of them out or weak, the fog is lit from the other's side.
    float from = v_light.x * (v_look.w - v_look.z) / max(v_look.z + v_look.w, 0.01);
    fog = v_fog.y * pow(max(1.0 - far / v_fog.x, 0.0), 0.5) * inside(side - from, v_light.x + least + ${float(HEADLIGHTS.cone.spread)} * ahead);
  }
  if (max(light, max(fog, glow)) < 0.02) discard;
  for (int i = 0; i < ${IN_WAY}; i++) {
    vec4 one = v_ways[i];
    if (one.z <= 0.0 || ahead < one.x || ahead > one.x + one.w) continue;
    // Behind them it gets lighter again.
    float shade = step(abs(side - one.y * ahead / one.x), one.z * ahead / one.x) * (1.0 - 0.6 * (ahead - one.x) / one.w);
    light *= 1.0 - shade;
    fog *= 1.0 - 0.7 * shade;
  }
  if (max(light, fog) >= 0.02) {
    vec2 ray = off / far * u_perMeter;
    // Of a roof only the edge that they shine at is lit: as its wall would be, and a character at least.
    float edge = max(${float(HEADLIGHTS.wall)}, 1.2 * min(u_box.x / max(abs(ray.x), 0.001), u_box.y / max(abs(ray.y), 0.001)));
    bool wall = walled(at);
    float deep = 0.0, leafy = 0.0;
    if (wall) {
      for (int i = 1; i <= 5 && deep == 0.0; i++)
        if (!walled(at - ray * edge * float(i) / 5.0)) deep = edge * float(i) / 5.0;
      if (deep == 0.0) light = fog = 0.0;
    }
    float stride = (far - deep) / 22.0;
    if (light + fog > 0.0)
      for (int i = 0; i < 22; i++) {
        float so = (float(i) + 0.5) * stride;
        vec2 on = v_lamp.xy + ray * so;
        // Its own lamps may touch a wall it stands at.
        if (so > 0.5 && walled(on)) {
          light = fog = 0.0;
          break;
        }
        if (leaves(on)) leafy += stride;
      }
    float crown = min(leafy / ${float(HEADLIGHTS.crown)}, 1.0);
    if (wall) {
      made = ${MADE.wall};
      light = min(1.8 * light, 1.0) * (1.0 - 0.35 * deep / edge);
      fog = 0.0;
    } else if (leaves(at)) {
      made = ${MADE.leaf};
      light = min(1.6 * light, 1.0) * (1.0 - 0.75 * crown);
    } else light *= 1.0 - 0.5 * crown;
    fog *= 1.0 - 0.6 * crown;
  }
  if (max(light, max(fog, glow)) < 0.02) discard;
  o_pick = vec4(light, fog, glow, (float(64 * made) + floor(63.0 * v_look.x * max(light, fog) + 0.5)) / 255.0);
}
`;

export const litFragment = /* glsl */ letters(`${drawingGlsl}${placeGlsl}
uniform sampler2D u_beams;
uniform sampler2D u_was;       // the picks as they were
uniform sampler2D u_ground;    // those of what stands still, without anyone or anything on it
${cellHashGlsl}${beamTintGlsl}
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
${inkedGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 beam = texelFetch(u_beams, at, 0), was = texelFetch(u_was, at, 0);
  float peak = peakOf(was.rgb);
  // Black is no ground: it is kept clear round someone.
  if (beam.a <= 0.0 || peak <= 0.0) discard;
  uint hash = cellHash(site());
  float dice = float(hash & 255u) / 256.0, other = float((hash >> 8) & 255u) / 256.0;
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  // In steps, each character of the ground with its own, so that an edge is one of characters.
  int lit = int(beam.r * 4.0 + 0.9 * dice), hazy = int(beam.g * 4.0 + 0.9 * dice), red = int(beam.b * 3.0 + 0.9 * other);
  int made = int(beam.a * 255.0 + 0.5) >> 6;
  bool wall = made == ${MADE.wall}, ink = inked(was.rgb), leaf = !ink && made == ${MADE.leaf};
  bool line = glyph == '-' || glyph == '_' || glyph == '=' || glyph == '~';
  bool thin = glyph == ' ' || glyph == '.' || glyph == ''' || glyph == '\`' || glyph == ',' || glyph == ':' || glyph == ';' || ink;
  vec3 color = was.rgb, tint = beamTint(beam);
  // Lane lines, arrows and crossings throw the light back to where it came from: they shine long
  // before the road round them does, and are dark again once it is gone. A kerb is no paint.
  bool painted = beam.r > 0.02 && !wall && !leaf && texelFetch(u_ground, at, 0) == was &&
    (glyph == '=' || glyph == '|' || glyph == '-' || glyph == '_' || glyph == '"' || glyph == '/' || glyph == '\\' || glyph == '<' || glyph == '>' || glyph == '^' || glyph == 'v') &&
    madeAt(middle()) == ${Ground.street} && inside(middle()) > (glyph == '=' ? 0.2 : ${float(PAINT.kerb)}) * u_box.y;
  if (painted) {
    float back = min(${float(PAINT.gain)} * pow(beam.r, ${float(PAINT.early)}), 1.0);
    if (glyph == '=' && back > 0.7) glyph = '#';
    color = mix(color / peak, mix(vec3(1.0), tint, 0.5), 0.25 * back) * max(peak, 0.3 + 0.7 * back);
  } else if (lit > 0) {
    float most = float(lit) / 4.0;
    // The bare road takes the color of the light, and what stands in it keeps more of its own.
    float takes = wall ? 0.6 : leaf ? 0.3 : thin || line ? 0.85 : 0.5;
    if (wall) glyph = lit > 2 ? '#' : lit > 1 && (thin || line) ? '%' : glyph;
    else if (leaf) glyph = lit > 2 ? (other < 0.35 ? '*' : other < 0.7 ? '&' : '%') : lit > 1 && thin ? '%' : glyph;
    else if (thin) glyph = lit > 3 ? (other < 0.6 ? '*' : '+') : lit > 2 ? (other < 0.75 ? '+' : ':') : lit > 1 || other < 0.3 ? ':' : '.';
    color = mix(color / peak, mix(tint * tint, tint, most * most), takes) * max(peak, 0.4 + 0.6 * most);
  }
  if (hazy > 0 && !wall && !painted && (thin || line || glyph == '+' || glyph == '*')) {
    glyph = hazy > 2 ? '*' : hazy > 1 ? '+' : ':';
    color = tint * (0.5 + 0.2 * float(min(hazy, 3)));
  }
  if (red > 0 && hazy == 0) {
    if (thin) glyph = red > 1 ? '+' : ':';
    color = mix(color, ${vec(TAIL)}, 0.35 + 0.2 * float(red));
  }
  put(glyph, color, vec4(1.0));
}
`);
