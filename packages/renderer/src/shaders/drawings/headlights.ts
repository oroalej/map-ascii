/**
 * Headlights (drawings/headlights.ts), one fragment a character. `headlight*` puts how much of their light
 * comes to each character into a small target, by the same rule as all light of the night
 * (light-field.ts): its color is that of the light, `HOLDS_BEAM` lux at full, and alpha what is lit, 64 times
 * `MADE`, the fog that shines in it, 4 times 0-15, and the glow of tail lamps in that, 0-3. Beams that
 * cross add up, in the color of both. What somebody in a beam keeps off is told by lamp-shadows.ts.
 * `litFragment` then goes over the picks: ink in the light is brighter and takes its color, and thin characters
 * give way to heavier ones.
 */
import { classId } from '../../classes';
import { HEAD_TINTS } from '../../life/headlight-looks';
import { HEADLIGHTS, IN_WAY } from '../../life/headlights';
import { SPILL } from '../../life/lamp-shadows';
import { HOLDS_BEAM, SEEN, seenGlsl, SOURCES } from '../../life/light-sources';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { inkedGlsl } from '../inked';
import { feetGlsl, FROM } from './shade';
import { shownGlsl, subAt } from './shown';
import { Ground, placeGlsl } from './streets';

/** The color of fog round a tail lamp. */
const TAIL = [1, 0.24, 0.17] as const;
/** How far from a kerb paint is, in rows. */
const PAINT = { kerb: 0.8 } as const;
const vec = (color: readonly number[]) => `vec3(${color.map(float).join(', ')})`;
/** How much more of it paint throws back, and how far beyond the end of the light on a road that on a wall is still seen, times that. */
const BACK = 6;
const PAST = 1.35;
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
/** What `headlightFragment` has left for a character. */
const beamAtGlsl = /* glsl */ `${seenGlsl}
uniform sampler2D u_beams;
uniform sampler2D u_lost;      // how much of that somebody keeps off (lamp-shadows.ts), in three parts
uniform float u_losing;        // 1 while that is known
float mostOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
// The light of all headlights that comes to a character, lux, in its color.
vec3 beamAt(ivec2 at) {
  vec3 beam = texelFetch(u_beams, at, 0).rgb, lost = texelFetch(u_lost, at, 0).rgb * u_losing;
  return beam * clamp(1.0 - (lost.r + lost.g + lost.b) / max(mostOf(beam), 0.004), 0.0, 1.0) * ${float(HOLDS_BEAM)};
}
float fogIn(float a) { return float((int(a * 255.0 + 0.5) >> 2) & 15) / 15.0; }
`;

/** Lights whoever moves (shaders/drawings/glide.ts) as the ground under them, in the color of the screens' light too. */
export const beamGlsl = /* glsl */ `
uniform float u_beamed;        // 1 while there are any
uniform sampler2D u_wash;      // the colored light of LED screens and lone lamps (screens/), of ${SEEN.full} lux at full
uniform sampler2D u_kept;      // and what somebody keeps off of it
uniform float u_washed;
${beamAtGlsl}
vec3 inBeam(vec3 color, ivec2 at) {
  if (u_beamed > 0.0) {
    vec3 beam = beamAt(at);
    float most = mostOf(beam), lit = max(seenOf(most), 0.6 * fogIn(texelFetch(u_beams, at, 0).a)), peak = mostOf(color);
    vec3 full = mix(color / max(peak, 0.001), beam / max(most, 0.001), 0.35 * lit) * pow(peak, 0.35);
    color = max(color, mix(color, full, min(1.4 * lit, 1.0)));
  }
  vec3 wash = max(texelFetch(u_wash, at, 0).rgb - texelFetch(u_kept, at, 0).rgb * u_losing, 0.0) * u_washed;
  float most = mostOf(wash), shone = seenOf(most * ${float(SEEN.full)}), own = mostOf(color);
  if (shone < 0.05 || own <= 0.0) return color;
  return mix(color / own, wash / most, min(0.7 * shone + 0.1, 0.65)) * max(own, 0.3 + 0.7 * shone);
}
`;

export const headlightVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_lamp;   // the middle between its lamps, canvas px, and the way they shine
layout(location = 1) in vec4 a_light;  // how far off that each lamp is, how far their light is seen, how they widen, m, and how bright each is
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
  float far = max(${float(PAST)} * a_light.y, a_fog.x * step(0.01, a_fog.y));
  float back = a_fog.z > 0.0 ? a_fog.w + ${float(HEADLIGHTS.tail.far)} : 0.0;
  float wide = max(a_light.x + 1.0 + u_box.x / u_perMeter + far * max(a_light.z + 0.1, 0.45), ${float(HEADLIGHTS.tail.far)});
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
uniform float u_losing;        // 1 while the shadows of those in the way are drawn by themselves
${headTintGlsl}${walledGlsl}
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
  float light = 0.0, fog = 0.0, slant = 1.0;
  int made = ${MADE.ground};
  if (ahead > 0.0) {
    // Right at the lamps it is a character wide. Each looks a little outward, so near by the road shows two.
    float least = max(0.5, 0.9 * u_box.x / u_perMeter), wide = least + v_light.z * ahead, apart = v_light.x * (1.0 + 0.12 * ahead);
    light = v_look.z * lamp(side + apart, wide) + v_look.w * lamp(side - apart, wide);
    light *= far * far / (far * far + ${float(SOURCES.headlight.near ** 2)});
    light += ${float(SPILL.share)} * (v_look.z + v_look.w) * inside(side, 0.3 + v_light.x + ${float(SPILL.widens)} * ahead);
    // By the distance; what stands upright has it full on, and the road at a slant.
    slant = ${float(SOURCES.headlight.high)} / sqrt(far * far + ${float(SOURCES.headlight.high ** 2)});
    light *= ${float(SOURCES.headlight.candela)} * v_light.w / (far * far + ${float(SOURCES.headlight.high ** 2)}) * (1.0 - smoothstep(0.8, 1.0, far / (${float(PAST)} * v_light.y)));
    // With one of them out or weak, the fog is lit from the other's side.
    float from = v_light.x * (v_look.w - v_look.z) / max(v_look.z + v_look.w, 0.01);
    fog = v_fog.y * pow(max(1.0 - far / v_fog.x, 0.0), 0.5) * inside(side - from, v_light.x + least + ${float(HEADLIGHTS.cone.spread)} * ahead);
  }
  if (light * slant < 0.3 && max(fog, glow) < 0.03 && !walled(at) && !leaves(at)) discard;
  for (int i = 0; i < ${IN_WAY}; i++) {
    vec4 one = v_ways[i];
    if (one.z <= 0.0 || ahead < one.x || ahead > one.x + one.w) continue;
    float shade = step(abs(side - one.y * ahead / one.x), one.z * ahead / one.x);
    light *= 1.0 - shade * (1.0 - u_losing);
    fog *= 1.0 - 0.7 * shade;
  }
  if (light + fog > 0.0) {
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
      light *= 1.0 - 0.35 * deep / edge;
      fog = 0.0;
    } else if (leaves(at)) {
      made = ${MADE.leaf};
      light *= 1.0 - 0.75 * crown;
    } else light *= slant * (1.0 - 0.5 * crown);
    fog *= 1.0 - 0.6 * crown;
  }
  int hazy = int(15.0 * min(fog, 1.0) + 0.5), red = int(3.0 * glow + 0.5);
  if (light < 0.3 && hazy + red == 0) discard;
  // Fog has the color too, where there is too little light for the road.
  o_pick = vec4(headTint(v_look.x) * min(max(light, 1.2 * float(min(hazy, 1))) / ${float(HOLDS_BEAM)}, 1.0), float(64 * made + 4 * hazy + red) / 255.0);
}
`;

export const litFragment = /* glsl */ letters(`${drawingGlsl}${placeGlsl}
uniform sampler2D u_was;       // the picks as they were
uniform sampler2D u_ground;    // those of what stands still, without anyone or anything on it
${cellHashGlsl}${beamAtGlsl}
${inkedGlsl}${feetGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 beam = texelFetch(u_beams, at, 0), was = texelFetch(u_was, at, 0);
  float peak = mostOf(was.rgb);
  // Black is no ground: it is kept clear round someone.
  if (beam.a <= 0.0 || peak <= 0.0) discard;
  uint hash = cellHash(site());
  float dice = float(hash & 255u) / 256.0, other = float((hash >> 8) & 255u) / 256.0;
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  // In steps, each character of the ground with its own, so that an edge is one of characters.
  vec3 shines = beamAt(at);
  float lux = mostOf(shines), light = seenOf(lux);
  int code = int(beam.a * 255.0 + 0.5), made = code >> 6;
  int lit = int(light * 4.0 + 0.9 * dice), hazy = int(fogIn(beam.a) * 4.0 + 0.9 * dice), red = int(float(code & 3) + 0.9 * other);
  bool wall = made == ${MADE.wall}, ink = inked(was.rgb), leaf = !ink && made == ${MADE.leaf};
  bool line = glyph == '-' || glyph == '_' || glyph == '=' || glyph == '~';
  bool thin = glyph == ' ' || glyph == '.' || glyph == ''' || glyph == '\`' || glyph == ',' || glyph == ':' || glyph == ';' || ink;
  vec3 color = was.rgb, tint = beam.rgb / max(mostOf(beam.rgb), 0.004);
  // In somebody's shadow it stays dark, by as much as is gone of all the light there is.
  float dark = u_losing * shadeOn(at);
  // Lane lines, arrows and crossings throw the light back to where it came from: they shine long
  // before the road round them does, and are dark again once it is gone. A kerb is no paint.
  bool painted = lux * ${float(BACK)} > ${float(SEEN.from)} && !wall && !leaf && texelFetch(u_ground, at, 0) == was &&
    (glyph == '=' || glyph == '|' || glyph == '-' || glyph == '_' || glyph == '"' || glyph == '/' || glyph == '\\' || glyph == '<' || glyph == '>' || glyph == '^' || glyph == 'v') &&
    madeAt(middle()) == ${Ground.street} && inside(middle()) > (glyph == '=' ? 0.2 : ${float(PAINT.kerb)}) * u_box.y;
  if (painted) {
    float back = seenOf(lux * ${float(BACK)});
    if (glyph == '=' && back > 0.7) glyph = '#';
    color = mix(color / peak, mix(vec3(1.0), tint, 0.5), 0.25 * back) * max(peak, 0.3 + 0.7 * back);
  } else if (lit > 0) {
    float most = float(lit) / 4.0;
    // The bare road takes the color of the light, and what stands in it keeps more of its own.
    float takes = wall ? 0.6 : leaf ? 0.3 : thin || line ? 0.85 : 0.5;
    if (wall) glyph = lit > 2 ? '#' : lit > 1 && (thin || line) ? '%' : glyph;
    else if (leaf) glyph = lit > 2 ? (other < 0.35 ? '*' : other < 0.7 ? '&' : '%') : lit > 1 && thin ? '%' : glyph;
    else if (thin && dark < ${FROM}) glyph = lit > 3 ? (other < 0.6 ? '*' : '+') : lit > 2 ? (other < 0.75 ? '+' : ':') : lit > 1 || other < 0.3 ? ':' : '.';
    color = mix(color / peak, mix(tint * tint, tint, most * most), takes) * max(peak, 0.4 + 0.6 * most) * (1.0 - 0.6 * dark);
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
