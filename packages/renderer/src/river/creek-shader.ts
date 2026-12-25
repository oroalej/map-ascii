/**
 * A creek in flood, in characters (river/creeks.ts): lanes of brown water that rush down it, each at a
 * pace of its own, foam on their backs and along its ragged edge, and a white wave where it runs
 * against the street that goes over it.
 */
import { classId } from '../classes';
import { drawingGlsl, letters } from '../shaders/drawings';
import { overRainGlsl } from '../shaders/ascii';
import { Ground, placeGlsl } from '../shaders/drawings/streets';
import { cellHashGlsl } from '../shaders/hash';
import { float } from '../shaders/float';
import { streakVertex } from './current';

export const TORRENT = {
  /** From one streak to the next in a lane, and half their length, in steps (`u_unit`). */
  apart: 11,
  long: [2.2, 4.6],
  /** The share of a lane's places that have one, and of those that are foam. */
  share: 0.88,
  pale: 0.55,
  /** How much slower and faster than the water the lanes are. */
  paces: [0.8, 1.25],
  /** Its mud and its foam. */
  water: 'vec3(1.0, 0.66, 0.36)',
  foam: 'vec3(1.0, 0.95, 0.84)',
} as const;

export const creekVertex = streakVertex;
export const creekFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${overRainGlsl}
uniform float u_lane;          // how wide a lane is, m, and how long a step along it
uniform float u_unit;
uniform float u_went;          // how far the water has run, m
uniform float u_near;
in vec4 v_way;                 // how far down the creek, and to the right of its line, m; how far it reaches to its left and right, m
in vec4 v_flow;                // the way it goes; how high it stands, 0-1; which creek
vec3 ink(float bright, float foam) {
  return clear(mix(${TORRENT.water}, ${TORRENT.foam}, foam)) * bright * mix(1.0, 0.55 + 0.35 * u_moonlight, u_lamps) * u_near;
}
bool isStreet(vec2 at) { return madeAt(at) == ${Ground.street} || inside(at) > 0.0; }
void main() {
  vec2 mid = middle(), way = normalize(v_flow.xy), side = vec2(-way.y, way.x);
  int made = madeAt(mid);
  // Where it reaches the river it is a fan in that (fans.ts).
  if (made == ${Ground.none} || classAt(mid) == ${classId('water_area')} || isStreet(mid)) discard;
  float s = v_way.x, off = v_way.y, half_ = off < 0.0 ? v_way.z : v_way.w;
  // At least as wide as the line of characters that it always is.
  float least = 0.5 * dot(abs(side), u_box) / u_perMeter;
  float ragged = 1.0 + 0.14 * sin(0.83 * s + v_flow.w) + 0.1 * sin(0.31 * s - 0.9 * v_flow.w);
  float shore = abs(off) / max(half_ * ragged, least);
  if (shore > 1.0) discard;
  look(mid);
  ivec2 at = site();
  int beat = int(floor(u_went / 1.1));
  uint dice = cellHash(at + beat * ivec2(919, 2729) & 4095);
  float rises = v_flow.z;
  // It breaks white on the bank of the street that it has to go under.
  if (rises > 0.3 && isStreet(mid + way * 1.3 * max(u_box.x, u_box.y))) {
    put(overRain((dice & 3u) == 0u ? '*' : (dice & 3u) == 1u ? '#' : (dice & 3u) == 2u ? 'o' : ':'), ink(2.1, 1.0), seen);
    return;
  }
  int glyph = -1;
  float bright = 0.0, foam = 0.0;
  for (int set_ = 0; set_ < 2; set_++) {
    float shift = 0.5 * float(set_), lane = floor(off / u_lane + shift);
    uint own = cellHash(ivec2(int(lane) * 2 + set_ + 512, int(v_flow.w + 0.5)));
    float x = s - u_went * mix(${TORRENT.paces.map(float).join(', ')}, float(own & 255u) / 255.0), apart = ${float(TORRENT.apart)} * u_unit;
    float line = (lane + 0.5 - shift + 0.3 * (float((own >> 8) & 255u) / 255.0 - 0.5)) * u_lane;
    int place = int(floor(x / apart));
    uint hash = cellHash(ivec2(place & 4095, int(own & 4095u)));
    vec4 roll = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
    if (roll.x > ${float(TORRENT.share)}) continue;
    float size = mix(${TORRENT.long.map(float).join(', ')}, roll.y) * u_unit;
    // From its tail to its head, 0-1.
    float along = 0.5 + 0.5 * (x - (float(place) + 0.5 + 0.2 * (roll.z - 0.5)) * apart) / size;
    if (along < 0.0 || along > 1.0) continue;
    float pale = step(roll.w, ${float(TORRENT.pale)}), shows = 0.45 + 0.55 * along;
    if (shows <= bright) continue;
    int drawn = stroke((off - line - 0.14 * u_lane * sin(s / (2.6 * u_unit) + 6.28 * roll.z)) * u_perMeter, side);
    if (drawn >= 0) { glyph = drawn; bright = shows; foam = pale * along; }
  }
  if (glyph >= 0) {
    if (glyph == '"') glyph = ''';
    else if (glyph == '-') glyph = foam > 0.4 ? '=' : '~';
    put(overRain(glyph), ink(1.8 + 1.3 * bright, foam), seen);
    return;
  }
  // Flecks of foam along its edge, and between the lanes darker water.
  if (shore > 0.72 && half_ > least) {
    glyph = (dice & 7u) == 0u ? 'o' : (dice & 7u) < 3u ? '.' : (dice & 7u) < 5u ? ''' : ' ';
    put(overRain(glyph), ink(1.9, 0.9), seen);
    return;
  }
  put((dice & 3u) == 3u ? overRain(' ') : overRain((dice & 1u) == 0u ? '~' : '-'), ink(1.0 + 0.5 * float((dice >> 4u) & 3u) / 3.0, 0.0), seen);
}
`);
