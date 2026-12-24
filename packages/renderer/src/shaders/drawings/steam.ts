/**
 * Steam over the streets when the sun comes out after rain (drawings/steam.ts): thin wisps off the
 * film that is still on the warm ground, which the wind draws out and carries a little way. Fewer
 * over a puddle, and none in the shadow of a cloud or where it is dry.
 */
import { SKY } from '../../life/sky';
import { steamGlsl } from '../../life/steam';
import { drawingGlsl, letters } from '../drawings';
import { cloudyGlsl } from './clouds';
import { Ground, placeGlsl } from './streets';
import { wetPlaceGlsl } from './streaks';

/** How large its billows are, m, and the finer curls in them. */
const BILLOWS = [7, 2.6] as const;
const cells = BILLOWS.map((meters) => Math.round(SKY.wrap / meters));

export const steamFragment = () =>
  letters(
    drawingGlsl +
      placeGlsl +
      wetPlaceGlsl +
      cloudyGlsl +
      /* glsl */ `
uniform sampler2D u_ground;    // the picks of all that stands still
uniform float u_steam;         // 0-1: how much rises where it is sunny
uniform vec2 u_blown;          // how far the wind has carried it, m
uniform vec2 u_curled;         // and its curls, at a pace of their own
uniform vec2 u_leans;          // how far off its place on the ground it is seen, canvas px
${steamGlsl}float curlAt(vec2 meters) { return skyNoise(meters - u_curled, ${cells[1]}, 90002u); }
void main() {
  vec2 mid = middle(), step_ = u_box / u_perMeter;
  int made = madeAt(mid);
  if (made == ${Ground.none}) discard;
  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  // Threads: along where a curl turns, in the thick of a billow, one character wide.
  float thick = smoothstep(0.4, 0.62, skyNoise(meters - u_blown, ${cells[0]}, 90001u));
  if (thick * u_steam <= 0.06) discard;
  float curl = curlAt(meters) - 0.5;
  vec2 up = vec2(curlAt(meters + vec2(step_.x, 0.0)), curlAt(meters + vec2(0.0, step_.y))) - 0.5 - curl;
  float off = abs(curl) / max(max(abs(up.x), abs(up.y)), 0.02);
  if (off > 0.55) discard;
  // Kerbs, paint, iron and names stay whole: it shows only over grain, and between the joints of paving.
  vec4 pick = texelFetch(u_ground, ivec2(gl_FragCoord.xy), 0);
  int under = int(pick.a * 255.0 + 0.5) & 127;
  bool joints = (under == '|' || under == '_') && (made == ${Ground.paving} || made == ${Ground.yard}) && inside(mid) < -2.0 * u_box.y;
  bool gap = under == ' ' && max(pick.r, max(pick.g, pick.b)) == 0.0;
  if (gap || !(joints || under == ' ' || under == '.' || under == ':' || under == ''' || under == '~')) discard;
  float water = wetHere(mid - u_leans);
  if (water <= 0.0) discard;
  uint h = cellHash(site() + ivec2(19, 407));
  float dice = float(h & 255u) / 255.0;
  float rises = u_steam * thick * steamOff(soaking, raining) * (water > 1.0 ? 0.6 : 1.0) * (1.0 - cloudedAt(meters));
  // It thins out character by character.
  if (rises < 0.06 + 0.5 * dice) discard;
  float lean = abs(up.y) / (abs(up.x) + 0.0001);
  int glyph = rises < 0.3 + 0.4 * dice ? (dice < 0.5 ? ''' : '.') : lean > 1.6 ? '~' : lean > 0.5 ? (up.x * up.y > 0.0 ? '/' : '\\') : up.x > 0.0 ? '(' : ')';
  look(mid);
  put(glyph, vec3(0.8, 0.84, 0.88) * (0.4 + 0.3 * rises), seen);
}
`,
  );
