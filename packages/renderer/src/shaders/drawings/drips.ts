/**
 * What drips off the trees after the rain (life/drips.ts), before the crowns are drawn over it: a drop
 * falls beside the rim and splashes, as the rain does (life/rings.ts), and those that a gust shakes off
 * fly with it, a stroke each.
 */
import { showerGlsl } from '../../life/cloudburst';
import { DRIPS, drippingGlsl } from '../../life/drips';
import { GUST, gustGlsl } from '../../life/gusts';
import { RINGS, ringGlsl } from '../../life/rings';
import { skyNoiseGlsl } from '../../life/sky';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { ambientGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { treePlaceGlsl } from '../trees';

export const dripVertex = letters(/* glsl */ `${treePlaceGlsl}
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_time;
uniform float u_rain;
uniform float u_wet;
flat out vec2 v_from;                  // the character it falls on
flat out float v_ring;                 // how wide its splash has opened, characters; below 0 while it falls
flat out int v_glyph;                  // what it is until then
${skyNoiseGlsl}
${gustGlsl}
${showerGlsl}
${drippingGlsl}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  int drop = gl_VertexID / 6, corner = gl_VertexID % 6;
  bool blown = drop % ${1 + DRIPS.gust} > 0;
  float every = blown ? ${float(DRIPS.every[1])} : ${float(DRIPS.every[0])};
  uint own = cellHash(ivec2(int(a_kind.x), 211 + drop));
  float turn = u_time / every + float(own & 255u) / 256.0, age = fract(turn) * every;
  if (age >= ${float(DRIPS.falls + DRIPS.splash)}) return;
  uint h = cellHash(ivec2(int(own >> 8u), int(turn)));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  Tree tree = placeTree();
  float room = max(${float(DRIPS.apart[0])} * u_perMeter, ${float(DRIPS.apart[1])} * u_box.x);
  if (float(drop / ${1 + DRIPS.gust}) * room > tree.radius) return;
  float amount = dripping(max(u_wet, soakedAt(tree.trunk)), max(u_rain, showerAt(tree.trunk)));
  if (dice.x >= amount) return;
  float fallen = age / ${float(DRIPS.falls)}, angle = dice.y * 6.2831853;
  vec2 at = tree.trunk + tree.radius * (1.0 + 0.3 * dice.z) * vec2(cos(angle), sin(angle));
  v_glyph = fallen < 0.5 ? ''' : '.';
  if (blown) {
    // The gust that was over it when it came off has been carried on since.
    vec2 ground = u_meterOrigin + (tree.trunk + u_shift) / u_cell * u_meterStep;
    float gust = u_wind * gustOver(ground + u_windDir * u_wind * ${float(GUST.speed)} * age);
    if (gust < mix(${float(DRIPS.shakes[0])}, ${float(DRIPS.shakes[1])}, dice.w)) return;
    vec2 side = vec2(-u_windDir.y, u_windDir.x), way = abs(u_windDir / u_box);
    at = tree.trunk + tree.radius * ((0.5 + 0.5 * dice.z) * u_windDir + 1.7 * (dice.y - 0.5) * side)
      + u_perMeter * ${float(DRIPS.blown)} * min(gust, 1.2) * min(fallen, 1.0) * u_windDir;
    v_glyph = way.x > 2.0 * way.y ? '-' : way.y > 2.0 * way.x ? '|' : u_windDir.x * u_windDir.y > 0.0 ? '\\' : '/';
  }
  v_from = floor((at + u_offset) / u_box);
  v_ring = fallen < 1.0 ? -1.0 : (age - ${float(DRIPS.falls)}) * ${float(RINGS.drop)};
  // A character while it falls, a character above where it lands, and then as many as the ring takes.
  if (v_ring < 0.0 && !blown && fallen < 0.5) v_from.y -= 1.0;
  vec2 reach = v_ring < 0.5 ? vec2(0.0) : vec2(2.0, 1.0);
  vec2 to = corner < 3 ? vec2(corner == 1, corner == 2) : vec2(corner > 3, corner != 4);
  gl_Position = vec4((v_from - reach + to * (1.0 + 2.0 * reach)) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`);

export const dripFragment = letters(/* glsl */ `${drawingGlsl}
uniform float u_time;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
flat in vec2 v_from;
flat in float v_ring;
flat in int v_glyph;
const float cloudShade = 1.0;
${cellHashGlsl}
${ambientGlsl}
${ringGlsl}
void main() {
  vec4 seen = sceneAt(middle(), 2.5);
  if (sparked(seen)) discard;
  int glyph = v_ring < 0.0 ? v_glyph : ringPart(floor(gl_FragCoord.xy) - v_from, v_ring);
  if (glyph < 0 || glyph == ' ') discard;
  // Water has the light that falls on it, and by night the color of the lamp near by.
  float light = lightOf(seen.rgb);
  vec3 color = mix(vec3(0.75, 0.88, 1.0), seen.rgb / max(max(seen.r, max(seen.g, seen.b)), 0.02), (1.0 - u_daylight) * smoothstep(0.2, 0.5, light) * 0.6);
  put(glyph, daylit(color) * clamp(0.6 + 1.8 * light, 0.75, 1.2) * (v_ring < 0.0 ? 1.0 : 1.1 - 0.25 * v_ring), seen);
}
`);
