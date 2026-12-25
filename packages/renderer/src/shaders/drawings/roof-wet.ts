/**
 * Wet roofs (life/roof-wet.ts), over the characters the roofs were drawn with (roofs.ts): a wet sheet
 * is darker and fuller in color, rain runs down it in bright drops, and it shines along its ribs in
 * the light of the lamps by night and in the sun by day. On a slab the water stands in pools.
 */
import { showerGlsl } from '../../life/cloudburst';
import { ROOF_WET, roofFilmGlsl } from '../../life/roof-wet';
import { float } from '../float';

/** Needs `drawingGlsl`, `cellHashGlsl`, `skyNoiseGlsl`, `air`, `slot`, and the `glyph` and `ink` to change. */
export const roofWetGlsl = /* glsl */ `
${showerGlsl}${roofFilmGlsl}
uniform float u_rain;
uniform float u_wet;
uniform float u_glare;         // how much of the sun is on the wet roofs
// What draw says of a character that lies open to the rain: how it keeps the water (eave, shade, lap,
// 0-1 each; less than 0 where nothing gets wet), the way down there, 0 on a slab; and whether the
// roof is too small for more than its color.
vec3 open_ = vec3(-1.0);
vec2 falls = vec2(0.0);
bool plainly = false;

float poolAt(vec2 at) { return textureLod(u_light, (at + u_shift) / u_cell / vec2(textureSize(u_light, 0)), 0.0).r; }
void wetRoof(vec2 mid, vec2 meters, vec4 seen) {
  float raining = max(u_rain, showerAt(mid)), wet = max(u_wet, soakedAt(mid));
  if (wet <= 0.001) return;
  ivec2 at = (u_base + slot) & 4095;
  uint die = cellHash(at + ivec2(409, 127));
  float hollow = smoothstep(0.15, 0.85, skyNoise(meters, 2730, 97u));
  float film = roofFilm(roofKeeps(hollow, open_.x, open_.y, open_.z), wet, raining, float(die & 255u) / 256.0);
  // A spot that is half dry is one or the other, character by character.
  if (film <= float(die >> 8u & 255u) / 256.0) return;
  // The lamps of the street by night, or what else lights it; the sun by day, or else the sky.
  float lamp = 0.0;
  if (u_night > 0.0) {
    lamp = poolAt(mid);
    // A slope mirrors the lamps it faces, from farther than their light reaches.
    vec2 way = falls / max(length(falls), 0.01);
    for (int i = 0; i < 8; i++) {
      vec2 to = i < 4 ? cornerOf(i) * 0.7 : vec2(float(i & 1), float(1 - (i & 1))) * (i < 6 ? 1.0 : -1.0);
      lamp = max(lamp, poolAt(mid + to * ${float(ROOF_WET.reach)} * u_perMeter) * (0.4 + 0.6 * max(dot(to, way), 0.0)));
    }
    lamp = u_night * smoothstep(0.03, 0.4, lamp);
  }
  float sun = u_glare * (1.0 - open_.y);
  vec3 glow = mix(air * vec3(0.72, 0.84, 1.0) * mix(0.8, 0.4, u_night), vec3(1.0, 0.78, 0.45), lamp);
  float other = u_night * smoothstep(0.35, 0.7, lightOf(seen.rgb));
  if (other > lamp) glow = seen.rgb / max(peakOf(seen.rgb), 0.02);
  lamp = max(lamp, other);
  glow = mix(glow, air * vec3(1.0, 0.97, 0.88), sun);
  bool slab = falls == vec2(0.0);
  ink = max(mix(vec3(dot(ink, vec3(0.33))), ink, 1.5), 0.0) * 0.52;
  if (plainly) {
    // From afar it shines here and there.
    if (float(die >> 16u & 255u) / 256.0 < 0.1 + 0.3 * max(lamp, sun)) ink = mix(ink, glow, 0.35 + 0.4 * max(lamp, sun));
    return;
  }
  if (slab) {
    if (hollow < 0.72) return;
    glyph = '~';
    ink = mix(ink, glow, 0.35 + 0.4 * max(lamp, sun));
    // Drops in it, each a moment of its own.
    uint drop = cellHash(at + ivec2(int(u_time * 3.0 + float(die >> 16u & 255u) / 256.0) * 31, 7));
    if (float(drop & 255u) / 256.0 < 0.16 * raining) glyph = (drop & 256u) == 0u ? 'o' : '.';
    return;
  }
  if (glyph == ' ') return;
  // Along the ribs, character by character: which rib, and how far down it.
  vec2 run = falls / u_box;
  float lean = abs(run.y) / max(abs(run.x), 0.001);
  bool level = lean < 0.62;
  int rib = level ? at.y : lean > 2.4 ? at.x : run.x * run.y > 0.0 ? at.x - at.y : at.x + at.y;
  int down = level ? (run.x > 0.0 ? at.x : -at.x) : run.y > 0.0 ? at.y : -at.y;
  uint line = cellHash(ivec2(rib, level ? 3 : 5));
  float shine = max(lamp, max(sun, 0.4 * raining));
  // Where it shines: a few characters of a rib at a time. They shiver while it rains.
  int from = down + int(line >> 8u & 7u);
  uint part = cellHash(ivec2(rib, from >> 3) + ivec2(level ? 71 : 0, 19));
  bool lit = (from & 7) < 2 + int(part >> 8u & 3u) && float(part & 255u) / 256.0 < 0.12 + 0.5 * shine;
  if (lit && raining > 0.0) lit = float(cellHash(at + int(u_time * 4.0)) & 255u) / 256.0 > 0.35 * raining;
  if (lit) ink = mix(ink, glow, 0.3 + 0.65 * shine);
  // The rain runs down it, a bright drop with a tail to a rib.
  if (float(line & 255u) / 256.0 < 0.6 * raining) {
    float cycle = level ? 22.0 : 12.0;
    float behind = fract((float(down & 4095) - u_time * (level ? 13.0 : 7.0)) / cycle + float(line >> 16u & 255u) / 256.0) * cycle;
    if (behind < 3.0) {
      if (behind >= 2.0) glyph = level ? '~' : ':';
      ink = mix(ink, glow, 0.35 + 0.2 * behind);
    }
  }
}
`;
