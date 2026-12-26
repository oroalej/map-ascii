/**
 * Solar lights set into a road (grounds/studs/), from straight above: pale blue ones along both edges and
 * amber ones down the middle, one character each. By day they are no more than small caps; at night
 * each shines by itself, and the harder it rains or the thicker the fog, the more of it is seen.
 */
import { asVec3, letters } from '../drawings';
import { float } from '../float';
import { ribbonGlsl } from './ribbon';
export { ribbonVertex as studsVertex } from './ribbon';

export const STUDS_LOOK = {
  /** Up to how much ground a character covers, m, they are seen at night, and by day; and any light round them. */
  far: 26,
  day: 0.8,
  glow: 2.2,
  /** How far in from the edge of the road the outer rows are, m. */
  in: 0.35,
  /** So many characters lie between two of a row at least: from afar only every second one is left, or fourth. */
  apart: 2,
  /** Blue as ice, or they would drown in the white line that is painted there; amber; and the cap by day. */
  edge: [0.42, 0.84, 1],
  middle: [1, 0.6, 0.08],
  cap: [0.72, 0.74, 0.76],
  /** The line that is painted there, which looks dull next to them. */
  paint: [0.34, 0.36, 0.4],
} as const;

export const studsFragment = letters(/* glsl */ `${ribbonGlsl}
uniform float u_edge;          // how far the outer rows are from the middle, m
uniform float u_long;          // how long the rows are, m
uniform float u_pitch;         // from one to the next along the road, m
uniform float u_murk;          // 0-1: how little else is seen there, in rain or fog
void main() {
  vec2 mid = middle();
  float wide = u_box.x / u_perMeter;
  if (u_lamps <= 0.0 && wide > ${float(STUDS_LOOK.day)}) discard;
  look(mid);
  if (!bare(madeAt(mid))) discard;
  lie();
  // From afar the three rows are one.
  bool rows = u_edge > reach.y;
  float row = rows ? sign(v_way.y) * step(0.5 * u_edge, abs(v_way.y)) * u_edge : 0.0;
  bool amber = rows && row == 0.0;
  float post = floor(v_way.x / u_pitch + 0.5) * u_pitch;
  if (post < 0.0 || post > u_long) discard;
  // Each comes on when it is dark enough for itself.
  uint own = cellHash(ivec2(int(post) + 90, int(sign(row)) + 61));
  float when = 0.6 * diceOf(own, 0), on = smoothstep(when, when + 0.3, u_lamps);
  vec3 tint = mix(${asVec3(STUDS_LOOK.edge)}, ${asVec3(STUDS_LOOK.middle)}, float(amber)) * (0.92 + 0.16 * diceOf(own, 8));
  // From it to the middle of this character, px: it is in one box, whichever way the road runs.
  vec2 off = ((v_way.x - post) * on_ + (v_way.y - row) * right_) * u_perMeter / u_box;
  if (off.x > -0.5 && off.x <= 0.5 && off.y > -0.5 && off.y <= 0.5) {
    if (on < 0.05) {
      if (wide > ${float(STUDS_LOOK.day)}) discard;
      put('.', clear(${asVec3(STUDS_LOOK.cap)}), seen);
    } else put(wide > 5.0 && u_murk < 0.3 ? '+' : '*', mix(tint, vec3(1.0), 0.2 + 0.4 * u_murk) * on * mix(1.1, 1.4, u_murk), seen);
    return;
  }
  if (on < 0.05) discard;
  // The light on the road round it: a short dash along the road, and in rain and fog a glow on all sides.
  float far = length(off * vec2(0.8, 1.0)), glow = wide > ${float(STUDS_LOOK.glow)} ? 0.0 : on * (1.0 - smoothstep(0.7, 1.5 + 1.2 * u_murk, far));
  int dash = alongAt(row);
  if (dash >= 0) put(dash, max(tint * glow, ${asVec3(STUDS_LOOK.paint)} * mix(1.0, 0.5, u_murk) * mix(4.0 * light, 1.0, on)), seen);
  else if (u_murk > 0.2 && glow > 0.12) put(glow > 0.4 ? ':' : '.', tint * glow * 0.75 * u_murk, seen);
  else discard;
}
`);
