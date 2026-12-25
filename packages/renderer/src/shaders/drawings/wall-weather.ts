/**
 * What the weather does to the walls that are seen because buildings lean (drawings/wall-weather.ts),
 * over the characters they were drawn with (facades.ts). Rain runs down them from under the roof and
 * makes them dark, gutters pour, and by night what is lit shines on the film of water; afterwards they
 * dry in patches. Flood water stands against them, rises and slaps, and leaves a brown line behind.
 */
import { showerGlsl } from '../../life/cloudburst';
import { FLOOD } from '../../life/flood';
import { MIRE, mireGlsl } from '../../life/mire';
import { roofFilmGlsl } from '../../life/roof-wet';
import { overRainGlsl } from '../ascii';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { builtGlsl, strokeGlsl } from './roofs';
import { MUD, wetGlsl } from './streets';
import { boardsGlsl, layWallGlsl, leaningWallVertex, meetsWallGlsl, onWallGlsl } from './walls';

/** The most waves that slap against walls at once and are told of. */
export const MOST_SLAPS = 6;
export const WALL_RAIN = {
  /** How wet the streets are once the rain has run all the way down a wall that it is blown against. */
  down: 0.4,
  /** How much of the rain a wall gets in still air, and how much more or less as the wind blows on it. */
  open: 0.7,
  blown: 0.35,
  /** How much of a color is left on a wet wall. */
  dark: 0.7,
  /** One gutter's mouth to the next, m, and between how much rain it begins to pour, and does. */
  gutters: 5.5,
  pours: [0.2, 0.6],
} as const;
export const WALL_FLOOD = {
  /** How much higher the water is drawn on a wall than it stands, or a hand of it could not be seen. */
  climbs: 2.6,
  /** From how deep it is on it is seen at all, m. */
  from: 0.015,
  /** How far a car's wave reaches along a wall, m, how high it is thrown there, m, and for how long, s. */
  reach: 3.2,
  high: 1.5,
  lasts: 0.85,
} as const;

export const wallWeatherVertex = leaningWallVertex();

export const wallWeatherFragment = () =>
  letters(/* glsl */ `${drawingGlsl}
${builtGlsl}
${strokeGlsl}
${tiltGlsl}
${leaningGlsl}
${onWallGlsl}
${meetsWallGlsl}
${wetGlsl}${boardsGlsl}${mireGlsl}${showerGlsl}${roofFilmGlsl}
${overRainGlsl}
uniform sampler2D u_was;       // the characters that the walls have
uniform sampler2D u_light;
uniform vec3 u_air;
uniform vec2 u_sun;
uniform float u_night;
uniform float u_time;
uniform float u_rain;
uniform float u_wet;
uniform float u_wind;
uniform vec2 u_windDir;
uniform int u_slapCount;
uniform vec4 u_slaps[${MOST_SLAPS}];     // waves against a wall: where, canvas px, for how long, s, and how hard, 0-1
float part8(uint hash, int from) { return float(hash >> from & 255u) / 255.0; }
// How many characters up a wall the water is that is so deep before it, m.
float rowsUp(float deep, float tall) {
  return deep < ${float(WALL_FLOOD.from)} ? 0.0 : max(1.0, deep * ${float(WALL_FLOOD.climbs)} / tall);
}
// By night, the brightest of what is lit just above or beside a character, and how near it is.
vec4 shineOn(ivec2 slot, int b, int up) {
  vec4 best = vec4(0.0);
  for (int far = 1; far <= 3; far++) for (int side = -1; side <= 1; side++) {
    ivec2 at = slot;
    at[b] += up * far;
    at[1 - b] += side;
    if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, textureSize(u_was, 0)))) continue;
    vec3 lit = texelFetch(u_was, at, 0).rgb;
    float much = smoothstep(0.42, 0.75, lightOf(lit)) * (1.15 - 0.25 * float(far) - (side == 0 ? 0.0 : 0.2));
    if (much > best.a) best = vec4(lit, much);
  }
  return best;
}
void main() {
  vec2 mid = middle(), foot = mid;
  ivec2 slot = ivec2(gl_FragCoord.xy), of;
  Seen shown = seenIn(slot);
  if (shown.what == ${Shown.roof}) discard;
  // Right before a wall is the ground that its gutters pour on.
  bool ground = shown.what == ${Shown.ground};
  if (ground) {
    vec2 way = normalize(v_wall.zw - v_wall.xy), out_ = vec2(way.y, -way.x);
    float off = dot(mid - v_wall.xy, out_);
    if (off < 0.0 || off > dot(abs(out_), u_box)) discard;
  } else if (!meets(mid, shown, foot, of)) discard;
  vec4 seen = sceneAt(mid, 2.5);
  if (sparked(seen)) discard;
${layWallGlsl}
  // The edge of the roof stays over it.
  if (min(before, after) < 0.0 || !ground && edged(mid, slot, b)) discard;
  int row = ground ? -1 : min(int(max((here[b] - base[b]) * way, 0.0)), rows - 1), top = rows - 1 - row;
  int column = columnOn(max(row, 0), here[a] - first, aside);
  float tall = high / float(rows);
  ivec2 at = site();
  uint die = cellHash(at + ivec2(409, 733)), line = cellHash(ivec2(column & 2047, v_die + 977));
  vec4 was = texelFetch(u_was, slot, 0);
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  vec3 ink = was.rgb, air = moonlit(u_air, lightOf(seen.rgb));
  bool changed = false;

  float raining = max(u_rain, showerAt(foot)), wet = max(u_wet, soakedAt(foot));
  // How deep the water before it is, as far up as any flood or wave comes.
  vec2 out2 = foot + n * u_perMeter, deep = vec2(-1.0);
  if (!ground && float(row) * tall < ${float(WALL_FLOOD.climbs * FLOOD.deepest + 1.5 * WALL_FLOOD.high)} + tall) deep = floodAt(metersAt(out2)) - ${float(FLOOD.kerb)};
  // What shines on the water, on the wall or before it: a window over it, or the lamps of the street.
  vec4 shine = vec4(0.0);
  if (u_night > 0.0 && (wet > 0.001 || deep.x > 0.0)) {
    shine = shineOn(slot, b, int(way));
    float lamp = smoothstep(0.03, 0.4, textureLod(u_light, (out2 + u_shift) / u_cell / vec2(textureSize(u_light, 0)), 0.0).r);
    if (0.6 * lamp > shine.a) shine = vec4(1.0, 0.78, 0.45, 0.6 * lamp);
    shine.a *= u_night;
  }
  vec3 sky = air * vec3(0.72, 0.84, 1.0) * mix(0.95, 0.45, u_night), glow = mix(sky, shine.rgb, min(1.0, 1.4 * shine.a));

  if (wet > 0.001) {
    float blows = clamp(${float(WALL_RAIN.open)} + ${float(WALL_RAIN.blown)} * u_wind * dot(n, -u_windDir), 0.25, 1.0);
    // It comes down from under the roof, in some columns sooner than in others.
    float down = min(1.0, wet / ${float(WALL_RAIN.down)}) * blows * (0.6 + 0.8 * part8(line, 0)) * min(1.0, 12.0 * raining);
    float hollow = smoothstep(0.15, 0.85, skyNoise(vec2(float(column) * across + float(v_die), float(row) * tall), 2730, 97u));
    float keeps = roofKeeps(hollow, row == 0 ? 1.0 : 0.0, dot(n, u_sun) > 0.0 ? 0.0 : 1.0, part8(line, 8));
    float film = roofFilm(keeps, wet * mix(0.6, 1.0, blows), 0.0, 1.0);
    if (float(top) < 1.1 * down * float(rows)) film = 1.0;
    // A lamp behind a window is as bright as ever.
    bool lamp = u_night > 0.3 && lightOf(ink) > 0.45;
    if (!ground && film > part8(die, 8)) {
      changed = true;
      if (!lamp) ink = max(mix(vec3(dot(ink, vec3(0.33))), ink, 1.4), 0.0) * mix(1.0, ${float(WALL_RAIN.dark)}, film);
      // What is lit shines on it: in streaks, as it runs.
      if (!lamp) ink = mix(ink, glow, (part8(line, 16) < 0.45 ? 0.75 : 0.35) * shine.a);
      // And there it goes: a bright drop with its tail, down a column.
      float cycle = float(rows) + 5.0, run = fract((float(top) - u_time * (4.5 + 3.0 * part8(line, 8))) / cycle + part8(line, 16)) * cycle;
      if (part8(line, 0) < 0.75 * raining * blows && run > cycle - 3.0 && !(glyph >= 'A' && glyph <= 'Z')) {
        float tail = cycle - run;
        glyph = lies ? (tail < 1.0 ? '!' : tail < 2.0 ? '|' : ':') : tail < 2.0 ? '-' : '~';
        ink = mix(ink, max(glow, sky), 0.85 - 0.18 * tail);
      }
    }
    // The gutter's mouths: what the roof has gathered falls clear of the wall, aside with the wind.
    int gap = max(int(${float(WALL_RAIN.gutters)} / across + 0.5), 4);
    float fallen = float(top) * tall;
    int blown = int(floor(0.22 * u_wind * u_windDir[a] * fallen / across + 0.5)), from_ = column - blown;
    int bay_ = from_ / gap;
    uint mouth = cellHash(ivec2(bay_, v_die + 31));
    float pours = smoothstep(${WALL_RAIN.pours.map(float).join(', ')}, raining + 0.25 * part8(mouth, 8) - 0.12);
    if (from_ >= 0 && long_ > 3.0 && high < 30.0 && from_ - bay_ * gap == int(mouth % uint(gap)) % max(int(long_), 1)) {
      uint beat = cellHash(ivec2(top - int(u_time * 10.0), int(mouth & 1023u)));
      float drips = raining > 0.05 || wet > 0.35 ? 0.07 : 0.0;
      if (part8(beat, 0) < max(0.92 * pours, drips)) {
        changed = true;
        bool full = part8(beat, 8) < pours;
        glyph = overRain(ground ? (part8(beat, 16) < 0.4 ? '*' : part8(beat, 16) < 0.75 ? 'o' : '~') : !full ? (lies ? ':' : '~') : lies ? (part8(beat, 16) < 0.6 ? '|' : '!') : part8(beat, 16) < 0.6 ? '=' : '-');
        ink = mix(sky, glow, 0.5) * (full ? 1.15 : 0.8);
      }
    }
  }

  if (!ground) {
    vec3 lit = clamp(0.45 + 4.0 * lightOf(sceneAt(out2, 2.5).rgb), 0.5, 1.1) * mix(vec3(1.0), vec3(0.62, 0.66, 0.8), u_night);
    float dice = part8(die, 0);
    // How high the water once was: a brown line, and under it the mud it left on the wall.
    float stood = u_mire.x > 0.0 ? rowsUp(deep.y, tall) : 0.0;
    if (stood > 0.0 && float(row) < stood) {
      vec2 mire = mireAt(deep.y);
      float left = 1.0 - mire.y / ${float(MIRE.litter)}, damp = max(1.0 - mire.y / ${float(MIRE.dries)}, wet);
      vec3 brown = mix(vec3(0.62, 0.5, 0.36), vec3(0.42, 0.26, 0.14), damp) * lit;
      if (float(row) + 1.0 >= stood) {
        if (dice < 1.6 * left) {
          changed = true;
          glyph = lies ? (dice < 0.5 ? '=' : dice < 0.8 ? '-' : '%') : dice < 0.7 ? '|' : '%';
          ink = brown * (1.0 + 0.3 * part8(die, 8));
        }
      } else if (dice < 1.4 * mire.x) {
        changed = true;
        ink = mix(ink, brown, 0.7);
        if (dice < 0.5 * mire.x) glyph = dice < 0.2 ? '%' : ':';
      }
    }
    float level = rowsUp(deep.x, tall);
    // A car's wave runs up the wall, and along it to both sides, where the water is shallow too.
    float thrown = 0.0;
    for (int i = 0; i < u_slapCount; i++) {
      float far = abs(dot(foot - u_slaps[i].xy, along)) / u_perMeter, off = abs(dot(foot - u_slaps[i].xy, n)) / u_perMeter;
      if (off > 3.0) continue;
      float age = u_slaps[i].z - 0.12 * far, up_ = clamp(age / 0.25, 0.0, 1.0) * (1.0 - smoothstep(0.3, ${float(WALL_FLOOD.lasts)}, age));
      thrown = max(thrown, u_slaps[i].w * up_ * exp(-far * far / ${float(WALL_FLOOD.reach ** 2)}));
    }
    if (max(level, thrown - 0.08) > 0.0) {
      // It is never still.
      level += 0.3 * sin(1.7 * u_time + 0.7 * float(column) + part8(line, 0)) * clamp(8.0 * deep.x, 0.0, 1.0);
      float over = level + thrown * ${float(WALL_FLOOD.high)} / tall * (0.7 + 0.6 * part8(line, 8));
      // A wall of one character would be gone behind it.
      if (deep.x >= ${float(WALL_FLOOD.from)} && (rows > 1 ? float(row) + 0.5 < level || row == 0 : dice < 0.4)) {
        changed = true;
        bool surface = float(row) + 1.5 >= level;
        uint wave = cellHash(ivec2(column + int(u_time * 1.2) & 1023, row + v_die));
        ink = (surface ? ${MUD.line} : mix(${MUD.shallow}, ${MUD.deep}, 0.7)) * lit * (0.8 + 0.35 * part8(wave, 8));
        glyph = surface ? (part8(wave, 0) < 0.75 ? '~' : '-') : part8(wave, 0) < 0.45 ? '~' : part8(wave, 0) < 0.85 ? '-' : ' ';
        ink = mix(ink, shine.rgb, 0.6 * shine.a * (part8(wave, 16) < 0.6 ? 1.0 : 0.4));
        if (surface) glyph = overRain(glyph);
      }
      if (thrown > 0.08 && float(row) + 0.5 < over && float(row) + 1.5 >= level) {
        // White where it is thrown up, in drops at the top of it.
        changed = true;
        bool rim = float(row) + 1.5 >= over;
        glyph = overRain(rim ? (dice < 0.4 ? '*' : dice < 0.7 ? 'o' : ''') : dice < 0.5 ? '%' : dice < 0.8 ? '*' : '~');
        ink = mix(vec3(0.95, 0.93, 0.88), ${MUD.line}, rim ? 0.0 : 0.35) * lit;
      }
    }
  }
  if (!changed) discard;
  o_pick = vec4(ink, float(glyph + 128) / 255.0);
}
`);
