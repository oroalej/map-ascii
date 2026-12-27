/**
 * The water of a flood as it goes down the streets (SPEC.md §4 "Storms"): streaks of foam that run the
 * way the street falls, as the rain does that made it, over all of its width, faster and closer the
 * deeper the water is and the steeper the street. Each lives for some seconds, as those of the river do
 * (river/current.ts), so that they needn't slide back as the water sinks. Between them there is the
 * flood's own water (shaders/drawings/streets.ts).
 */
import { FLOOD } from '../life/flood';
import { overRainGlsl } from '../shaders/ascii';
import { float } from '../shaders/float';

export const FLOWS = {
  /** How fast, m/s, on the shallowest water, how much more for each m of depth, and at most. */
  slow: 0.3,
  deep: 3.6,
  most: 2.6,
  /** A slope of so much, per mille, takes it along like that; a level street and a steep one so much less and more. */
  slope: 5,
  slopes: [0.7, 1.7],
  /**
   * How long a streak lives, s, how far it is to the next one, and half its length, all in steps
   * (`u_unit`): so it never gets farther than the shader looks for it.
   */
  lasts: 4,
  apart: 13,
  long: [2.8, 5.8],
  /** How deep it has to be for the first to show, and from where on they are at their clearest, m. */
  shows: [0.04, 0.16],
  /** The share of the places that have one where it is slow, and where it rushes. */
  share: [0.55, 0.95],
  foam: [1, 0.95, 0.84],
  water: [0.95, 0.77, 0.54],
} as const;

/** How fast the water of a flood goes, m/s, where it is so deep, m, on a slope of so much, per mille. */
export const flowsAt = (deep: number, slope: number) => {
  const [level, steep] = FLOWS.slopes;
  const falls = Math.min(steep, Math.max(level, Math.sqrt(slope / FLOWS.slope)));
  return deep <= 0 ? 0 : Math.min(FLOWS.most, (FLOWS.slow + FLOWS.deep * deep) * falls);
};

export const vec3 = (color: readonly number[]) => `vec3(${color.map(float).join(', ')})`;
/** Goes over `placeGlsl` and the threads of the streams (shader.ts). */
export const floodFlowGlsl = /* glsl */ `${overRainGlsl}
// How deep the water is hereabouts, m, without the little hollows, or a streak would be torn between them.
float aboutAt(vec2 meters) {
  float low = lowestAt(meters) + ${float(0.5 * (1 - FLOOD.share))};
  return clamp((low - shoreAt(u_flood)) * ${float(FLOOD.depth)}, 0.0, ${float(FLOOD.deepest)});
}
// s and y: how far down the street this is, and to the right of its middle, m. deep: the water here, m.
void flow(vec2 mid, vec2 dir, vec2 n, float s, float y, float slope, float deep, int own, float px) {
  float speed = min(${float(FLOWS.most)}, (${float(FLOWS.slow)} + ${float(FLOWS.deep)} * aboutAt(metersAt(mid))) * clamp(sqrt(slope / ${float(FLOWS.slope)}), ${FLOWS.slopes.map(float).join(', ')}));
  float lane_ = exp2(ceil(log2(1.3 * u_box.y * px))), apart = ${float(FLOWS.apart)} * u_unit, lasts = ${float(FLOWS.lasts)} * u_unit;
  int glyph = -1;
  float bright = 0.0, foam = 0.0, rush = min(1.0, speed / 1.6);
  for (int set_ = 0; set_ < 2; set_++) {
    float half_ = 0.5 * float(set_), lane = floor(y / lane_ + half_);
    for (int i = -1; i <= 1; i++) {
      ivec2 cell = ivec2(int(floor(s / apart)) + i, int(lane) * 2 + set_ + own);
      float beat = u_time / lasts + float(cellHash(cell & 4095) & 255u) / 256.0, age = fract(beat);
      uint hash = cellHash((cell + int(floor(beat)) * ivec2(919, 2729)) & 4095);
      vec4 dice = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
      if (dice.y > mix(${FLOWS.share.map(float).join(', ')}, rush)) continue;
      float at = (float(cell.x) + 0.5 + 0.5 * (dice.z - 0.5)) * apart + 1.4 * speed * (age - 0.5) * lasts, grown = sin(3.14159 * age);
      float size = u_unit * mix(${FLOWS.long.map(float).join(', ')}, dice.w) * (0.6 + 0.7 * rush) * (0.35 + 0.65 * grown), along = 0.5 + 0.5 * (s - at) / size;
      if (along < 0.0 || along > 1.0) continue;
      float shows = smoothstep(0.0, 0.3, grown) * (0.4 + 0.6 * along);
      if (shows <= bright) continue;
      int drawn = stroke((y - (lane + 0.5 - half_ + 0.5 * (dice.x - 0.5)) * lane_ - 0.12 * lane_ * sin(s / (3.0 * u_unit) + 6.28 * dice.x)) * u_perMeter, n);
      if (drawn >= 0) { glyph = drawn; bright = shows; foam = step(fract(dice.x * 13.0 + dice.w * 7.0), 0.35 + 0.4 * rush) * along; }
    }
  }
  float shows = smoothstep(${FLOWS.shows.map(float).join(', ')}, deep);
  bright *= shows;
  float lit = mix(1.0, 0.6 + 0.3 * u_moonlight, u_lamps);
  if (glyph < 0 || bright < 0.12) {
    // Between them it is dark, and goes along with them; where it is deep, few of the drops show on it.
    uint grain = cellHash(ivec2(int(floor((s - 0.8 * u_time) / (3.0 * u_unit))), int(floor(y / (0.5 * lane_))) + own) & 4095);
    if (float(grain & 255u) / 255.0 > 0.75 * shows) discard;
    put(overRain((grain & 0x700u) == 0u ? '~' : (grain & 0x700u) < 0x400u ? '-' : ' '), clear(${vec3(FLOWS.water)}) * 0.8 * lit, seen);
    return;
  }
  if (glyph == '"') glyph = ''';
  else if (glyph == '-') glyph = foam > 0.45 ? '=' : '~';
  put(bright > 0.3 ? overRain(glyph) : glyph, clear(mix(${vec3(FLOWS.water)}, ${vec3(FLOWS.foam)}, foam)) * (1.1 + 1.2 * bright) * lit, seen);
}
`;
