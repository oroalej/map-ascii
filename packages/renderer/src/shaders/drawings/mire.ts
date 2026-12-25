/**
 * The mud in the streets once the water has gone down (life/mire.ts), as the ground is drawn with it
 * (`groundFragment` in streets.ts): thick and dark in the hollows and along the kerbs, with a broken
 * line of leaves and litter where the water's edge was. The traffic soon drives clean lanes through
 * it. It dries pale, and goes a character at a time.
 */
import { MIRE } from '../../life/mire';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** What the wheels keep clean, m from the kerb of a street. */
const RUTS = {
  /** The middle of the lane beside the kerb, and how far on the next one is. */
  lane: 2.1,
  lanes: 3.3,
  /** Half of what is between the wheels of one vehicle. */
  gauge: 0.8,
  /** From how much ground a character covers across the lane, m, it is one track and not two. */
  one: 1.3,
  /** Between when after the water has gone they are driven clean, s. */
  worn: [10, 70],
} as const;
/** From how much mud on nothing that lies on the street shows through anywhere, and where it all does. */
const COVERED = [0.35, 0.75] as const;
/** Needs `mireGlsl` before it. */
export const miredGlsl = /* glsl */ `
// Whether mud hides what is painted or lies on this character of the ground, where the water stood so deep, m.
bool mired(float stood, ivec2 at) {
  return stood > 0.0 && mireAt(stood).x > mix(${COVERED.map(float).join(', ')}, float(cellHash(at) & 255u) / 255.0);
}
`;

/** Mud, wet and dry; beside the street it is dimmer, so that one still sees where the street is. */
const TONES = {
  wet: 'vec3(0.4, 0.25, 0.15)',
  dry: 'vec3(0.56, 0.49, 0.4)',
  sky: 'vec3(0.62, 0.7, 0.8)',
  /** Leaves, green and long dead; straw and twigs; and what somebody has lost. */
  leaf: 'vec3(0.38, 0.56, 0.18)',
  dead: 'vec3(0.66, 0.46, 0.16)',
  twig: 'vec3(0.8, 0.68, 0.46)',
} as const;

/** Needs `placeGlsl`, `stroke` and `mireGlsl` before it. */
export const miryGlsl = /* glsl */ `
// Where a street is a band of characters: -1, or what the mud makes of it, which is thinner in the middle.
int miryBand(float deep, float d, uint hash, out vec3 ink) {
  float much = mireAt(deep).x, dice = float(hash & 255u) / 255.0;
  if (much <= 0.0) return -1;
  much += 0.35 * (1.0 - smoothstep(1.2, 3.0, d / u_perMeter));
  ink = ${TONES.wet} * (0.85 + 0.3 * float((hash >> 8) & 255u) / 255.0);
  return dice > 1.6 * much ? -1 : dice < 0.7 * much ? '%' : ':';
}
// Whether wheels go over this character, d px inside a street whose kerb is that way.
bool rutted(float d, vec2 n) {
  vec2 step_ = abs(n) * u_box;
  float lane = ${float(RUTS.lane)} + ${float(RUTS.lanes)} * floor(max(0.0, d / u_perMeter - ${float(RUTS.lane - RUTS.lanes / 2)}) / ${float(RUTS.lanes)});
  if (max(step_.x, step_.y) > ${float(RUTS.one)} * u_perMeter) return stroke(d - lane * u_perMeter, n) >= 0;
  return stroke(d - (lane - ${float(RUTS.gauge)}) * u_perMeter, n) >= 0 || stroke(d - (lane + ${float(RUTS.gauge)}) * u_perMeter, n) >= 0;
}
// The mud where the water stood so deep at its highest, m, and so much deeper a character on, across
// and down; -1: what is under it.
int miry(float deep, vec2 slope, bool street, float d, vec2 n, uint hash, float patchy, out vec3 ink) {
  if (deep <= 0.0) return -1;
  vec2 mire = mireAt(deep);
  float dice = float(hash & 1023u) / 1023.0, own = float((hash >> 10) & 255u) / 255.0, grain = float((hash >> 18) & 255u) / 255.0;
  float beside = street ? 1.0 : 0.62;
  // How many characters it is to the edge of the water, by where the bottom goes.
  float off = deep / max(max(abs(slope.x), abs(slope.y)), 0.0005);
  if (off < 1.5 + grain && deep < ${float(MIRE.tide)} && dice < smoothstep(0.3, 0.45, patchy) * min(1.0, 3.0 - 3.0 * mire.y / ${float(MIRE.litter)})) {
    // What the water's edge has left: in clumps, some of it still green.
    ink = quiet(own < 0.3 ? ${TONES.leaf} : own < 0.68 ? ${TONES.dead} : ${TONES.twig}, 4.5) * (0.75 + 0.4 * dice) * mix(0.8, 1.0, beside);
    if (grain > 0.95 && u_box.x < 0.8 * u_perMeter) {
      ink = clear(own < 0.4 ? vec3(0.95, 0.35, 0.3) : own < 0.7 ? vec3(0.4, 0.72, 1.0) : vec3(0.95));
      return 'o';
    }
    return grain < 0.2 ? '%' : grain < 0.4 ? '&' : grain < 0.55 ? '*' : grain < 0.7 ? ';' : own < 0.35 ? '/' : own < 0.7 ? '=' : '\\';
  }
  if (mire.x <= 0.0) return -1;
  float much = mire.x + 0.5 * (patchy - 0.5);
  if (street) {
    much += 0.35 * (1.0 - smoothstep(0.6, 1.5, d / u_perMeter));
    // The wheels take it with them, and leave a little of it between them.
    if (d > 0.0 && rutted(d, n) && dice < 1.1 * smoothstep(${RUTS.worn.map(float).join(', ')}, mire.y)) return -1;
  } else much -= ${float(MIRE.beside)};
  if (dice > 1.5 * much) return -1;
  float wet = max(1.0 - mire.y / ${float(MIRE.dries)}, u_wet);
  ink = quiet(mix(${TONES.dry}, ${TONES.wet}, wet), 4.4) * (0.72 + 0.5 * own) * beside;
  // While it is wet the sky shines on it here and there.
  if (grain > 1.0 - 0.07 * wet) {
    ink = quiet(${TONES.sky}, 4.0) * beside;
    return '-';
  }
  return much > 0.72 ? (grain < 0.55 ? '%' : grain < 0.8 ? ':' : ';') : much > 0.45 ? (grain < 0.25 ? '%' : grain < 0.7 ? ':' : ',') : grain < 0.5 ? '.' : ',';
}
`;
