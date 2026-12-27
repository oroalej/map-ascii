/**
 * River weeds (SPEC.md §4 "Water"): ribbons as long as a person, rooted in the bed, that all stream the way
 * the water goes and wind in it. They stand in beds, thickest while the river is low, and lie under
 * everything else: the current's streaks (river/current.ts) go over them, so they are drawn where it leaves
 * room. A streak slides along and is blue; a weed stays where it is, waves and is green.
 */
import { float } from '../shaders/float';

export const WEEDS = {
  /** A bed: how large the places are that may have one, m, and how many do at the most. */
  bed: 13,
  share: 0.3,
  /** From one ribbon to the next along the river, and how wide a lane of them is, in rows. */
  apart: 7,
  lane: 0.9,
  /** How long one is, m, and how much of that it has in still water. */
  long: [4.5, 9.5],
  limp: 0.4,
  /** The speed that has them stretched out, m/s. */
  taut: 0.6,
  /** How far its tip swings to a side, in rows; from one bend to the next, m; and how fast they run down it. */
  swings: 0.95,
  bends: 5.2,
  runs: 1.35,
  /** How close to a bank they grow, m, and as a share of the way there from the middle. */
  bank: 0.8,
  /** From how much ground to a character, m, they fade to none. */
  far: [1.9, 2.7],
  /** How much of them there has to be for the legend to name them, 0-1. */
  seen: 0.15,
} as const;

/** `drifts(at)`: noise that is smooth from one place of a lattice to the next, 0-1. After `cellHashGlsl`. */
export const noiseGlsl = /* glsl */ `
float dice(ivec2 at) { return float(cellHash(at & 4095) & 1023u) / 1023.0; }
float drifts(vec2 at) {
  ivec2 cell = ivec2(floor(at));
  vec2 t = fract(at);
  t = t * t * (3.0 - 2.0 * t);
  return mix(mix(dice(cell), dice(cell + ivec2(1, 0)), t.x), mix(dice(cell + ivec2(0, 1)), dice(cell + 1), t.x), t.y);
}
`;

/**
 * `groundAt()`: where the character is, m east and south of the city's middle, for what has a place of its
 * own: how far down its river it is depends on which tile came first (ways.ts `joined`).
 */
export const groundAtGlsl = /* glsl */ `
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
vec2 groundAt() { return u_meterOrigin + (middle() + u_shift) / u_cell * u_meterStep; }
`;

/**
 * `weedAt(s, off, half, speed, lane)`: the character of a ribbon there, or -1, and its color in `weed`.
 * For the streaks' own shader, whose uniforms and `stroke` it goes by; `u_weeds` is how thick they stand.
 */
export const weedGlsl = /* glsl */ `
uniform float u_weeds;         // 0-1: how much of the river's weeds there is
${noiseGlsl}
${groundAtGlsl}
vec3 weed;
int weedAt(float s, float off, float room, float speed, int river, vec2 side) {
  if (u_weeds <= 0.0 || room < ${float(WEEDS.bank)}) return -1;
  float row = u_box.y / u_perMeter, wide = max(${float(WEEDS.lane)} * row, 0.55), long_ = max(1.0, 1.4 * u_box.x / u_perMeter);
  float apart = ${float(WEEDS.apart)} * long_, taut = min(1.0, abs(speed) / ${float(WEEDS.taut)}), way = speed < 0.0 ? -1.0 : 1.0;
  vec2 ground = groundAt();
  int glyph = -1;
  float best = 0.0;
  for (int set_ = 0; set_ < 2; set_++) {
    float half_ = 0.5 * float(set_), at = off / wide + half_;
    // A ribbon swings over its neighbors' lanes.
    for (int beside = -1; beside <= 1; beside++) {
      float lane = floor(at) + float(beside);
      for (int back = -2; back <= 1; back++) {
        ivec2 cell = ivec2(int(floor(s / apart)) + back, int(lane) * 2 + set_ + river);
        uint hash = cellHash((cell + ivec2(311, 1733)) & 4095);
        vec4 own = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
        float root = (float(cell.x) + own.x) * apart, middle_ = (lane + 0.5 - half_ + 0.4 * (own.y - 0.5)) * wide;
        float reach = mix(${WEEDS.long.map(float).join(', ')}, own.w) * long_ * mix(${float(WEEDS.limp)}, 1.0, taut) * (0.6 + 0.4 * u_weeds);
        float down = (s - root) * way / reach;
        if (down < 0.0 || down > 1.0) continue;
        float phase = 6.28318 * ((s - root) * way / (${float(WEEDS.bends)} * long_) + own.y) - u_clock * ${float(WEEDS.runs)};
        float swing = ${float(WEEDS.swings)} * row * down * (0.5 + 0.5 * taut);
        float line = middle_ + swing * sin(phase);
        float leans = swing * cos(phase) * 6.28318 / (${float(WEEDS.bends)} * long_);
        float shows = (1.0 - 0.45 * down) * (0.75 + 0.25 * own.z);
        if (shows <= best) continue;
        vec2 along = vec2(side.y, -side.x);
        vec2 across = normalize(side - along * leans);
        int drawn = stroke((off - line) * u_perMeter / sqrt(1.0 + leans * leans), across);
        if (drawn < 0) continue;
        // Whether there is a bed where it has its root: last, as it takes the most to know.
        float bed = drifts((ground + vec2(side.y, -side.x) * (root - s) + side * (middle_ - off)) / ${float(WEEDS.bed)});
        if (bed > ${float(WEEDS.share)} * u_weeds + 0.12 * (own.z - 0.5)) continue;
        glyph = drawn;
        best = shows;
        // Fresh green at the tips, which come up into the light, dark at the root.
        weed = mix(vec3(0.07, 0.36, 0.26), vec3(0.34, 0.78, 0.36), clamp(0.2 + 0.7 * down + 0.4 * (own.w - 0.5), 0.0, 1.0));
        // The curls of a leaf rather than a pen's stroke.
        if (glyph == '|') glyph = own.z < 0.5 ? '(' : ')';
        else if (glyph == '-' || glyph == '"') glyph = '~';
        else if (glyph == '_') glyph = ',';
      }
    }
  }
  return glyph;
}
`;

/** How thick the weeds stand on a day that has them so thick, in a river so wild. */
export const weedy = (weeds = 0, wild: number, rush = 0) => weeds * Math.max(0, 1 - 1.6 * Math.max(wild, rush)); // prettier-ignore
