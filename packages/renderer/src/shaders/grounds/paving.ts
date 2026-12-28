/**
 * A road that isn't open yet, and the new concrete over its gravel (grounds/roadwork/), from straight above:
 * the steel in its boards where they pour next, what is still wet, and the slabs behind that with their
 * joints, paler from day to day. One lane is a little ahead of the other.
 */
import { letters } from '../drawings';
import { concreteGlsl, CONCRETE, jointGlsl } from '../drawings/concrete';
import { Ground, UNDER } from '../drawings/streets';
import { float } from '../float';
import { laidGlsl, ribbonGlsl } from './ribbon';
export { ribbonVertex as pavingVertex, ribbonVertex as pavingFarVertex } from './ribbon';

export const PAVING_LOOK = {
  /** Up to how much ground a character covers, m, one sees any of it, and its bars and boards. */
  far: 9,
  near: 0.8,
  /** How much steel lies ahead of what is poured, and how much of that is still wet, m. */
  steel: 9,
  wet: 4.5,
  /** From bar to bar along the road and across, m. */
  bars: [1.5, 0.9],
  /** How far the lane on its right is behind the other, m. */
  behind: 18,
} as const;

export const pavingFragment = letters(/* glsl */ `${ribbonGlsl}${concreteGlsl}${jointGlsl}
uniform float u_front;         // how far along they have poured, m
uniform float u_half;          // half as wide as it is, m
uniform float u_pace;          // m a day
void main() {
  float aside = v_way.y;
  if (abs(aside) > u_half) discard;
  float past = (aside > 0.0 ? max(0.0, u_front - ${float(PAVING_LOOK.behind)}) : u_front) - v_way.x;
${laidGlsl}  bool near = wide < ${float(PAVING_LOOK.near)};
  int glyph;
  vec3 ink;
  // The boards that keep it in, along both sides of what is not dry yet.
  int board = past > -${float(PAVING_LOOK.steel)} && u_front > 0.0 && past < ${float(PAVING_LOOK.wet * 3)} && near ? max(alongAt(sign(aside) * (u_half - 0.12)), past < 0.0 ? alongAt(0.0) : -1) : -1;
  if (past < -${float(PAVING_LOOK.steel)} || u_front <= 0.0) {
    // Gravel that was rolled flat, pale from afar, and lighter where the wheels go.
    float ruts = near ? smoothstep(0.9, 0.2, abs(abs(abs(aside) - 0.5 * u_half) - 0.9)) : 0.5;
    glyph = !near ? (dice < 0.8 ? '=' : '-') : ruts > 0.5 ? (dice < 0.8 ? '=' : '-') : dice < 0.4 ? ':' : dice < 0.7 ? ';' : dice < 0.85 ? 'o' : '.';
    ink = mix(vec3(0.72, 0.62, 0.48), vec3(0.94, 0.86, 0.7), 0.35 * other + 0.65 * ruts);
  } else if (board >= 0) {
    glyph = board;
    ink = vec3(0.86, 0.62, 0.36);
  } else if (past < 0.0) {
    // Bars both ways, over the gravel.
    vec2 pitch = max(vec2(${PAVING_LOOK.bars.map(float).join()}), 2.4 * reach);
    int one = alongAt(sign(aside) * nearest(abs(aside), pitch.y)), other_ = acrossAt(nearest(v_way.x, pitch.x));
    if (!near && dice > 0.55) discard;
    glyph = !near ? '+' : one >= 0 && other_ >= 0 ? '+' : max(one, other_);
    ink = vec3(0.78, 0.47, 0.32);
    if (glyph < 0) {
      glyph = dice < 0.5 ? '.' : ':';
      ink = vec3(0.6, 0.54, 0.46);
    }
  } else {
    float days = past / u_pace;
    float dry = smoothstep(0.0, 7.0, days);
    bool wet = past < ${float(PAVING_LOOK.wet)};
    ink = mix(vec3(0.56, 0.6, 0.62), concreteInk(0.0), 0.35 + 0.65 * dry);
    glyph = wet ? (dice < 0.6 ? '=' : '-') : concretePart(site(), 0.0, dice, 1.0);
    // Its joints are cut the day after.
    if (!wet && wide * 3.0 < ${float(CONCRETE.slab)}) {
      int joint = max(acrossAt(nearest(v_way.x, ${float(CONCRETE.slab)})), near ? alongAt(0.0) : -1);
      if (joint >= 0) {
        glyph = joint;
        ink = vec3(${CONCRETE.joint.map(float).join()}) * 1.5;
      }
    }
    if (wet) ink *= 1.0 + 0.25 * sun;
  }
  put(glyph, sunned(ink * (1.0 - 0.25 * u_wet), sun, mix(7.0, 2.4, u_lamps)) * tone, seen);
}
`);

/** The same from afar (`isFar`), over the lines that streets are there: pale, and as wide as it is. */
export const pavingFarFragment = letters(/* glsl */ `${ribbonGlsl}
uniform float u_front;
uniform float u_half;
void main() {
  vec2 mid = middle();
  look(mid);
  if (floodOn(mid, ${Ground.street}, 1.0) > ${float(UNDER.shore)}) discard;
  lie();
  int line = alongAt(0.0);
  if (abs(v_way.y) > u_half && line < 0) discard;
  bool gravel = v_way.x > u_front;
  float dice = diceOf(cellHash(site() + 4400), 0);
  vec3 ink = gravel ? vec3(0.95, 0.82, 0.62) : vec3(0.78, 0.84, 0.95);
  put(abs(v_way.y) > u_half ? line : dice < 0.8 ? '=' : '-', ink * (0.85 + 0.3 * dice) * mix(clamp(0.5 + 3.0 * light, 0.6, 1.0), clamp(5.0 * light, 0.35, 1.0), u_lamps), seen);
}
`);
