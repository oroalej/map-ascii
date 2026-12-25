/**
 * Streets of concrete (the pack's `streets.concrete`) from above, for the streets' shaders
 * (streets.ts): pale slabs with a fine broomed grain and dark joints between them. New ones are nearly white. Tires and oil
 * darken them over the years, and late they crack.
 *
 * The strips say where they are (shaders/roads.ts), and the street's own record where its joints run.
 */
import { float } from '../float';

export const CONCRETE = {
  /**
   * From one joint across the street to the next, m: from so few characters on a joint has room for
   * its slab, and only every second one is drawn where that is more than one of them.
   */
  slab: 4.5,
  room: 3,
  /** Its color when it is new, and when it is old. */
  pale: [1, 0.98, 0.9],
  stained: [0.78, 0.74, 0.65],
  /** The tar in the joints. */
  joint: [0.36, 0.33, 0.31],
  /** From how much wear on it cracks, 0-1. */
  cracks: 0.75,
} as const;

const vec = (color: readonly number[]) => `vec3(${color.map(float).join()})`;

/** Its color by how worn it is, and what a character of it is. */
export const concreteGlsl = /* glsl */ `
vec3 concreteInk(float wear) { return mix(${vec(CONCRETE.pale)}, ${vec(CONCRETE.stained)}, sqrt(wear)); }
int concretePart(ivec2 at, float wear, float dice, float patchy) {
  // Even and dense, where asphalt is dark and open; what is old has lost some of its skin.
  if (dice < 0.4 * wear * patchy) return dice < 0.1 * wear ? ',' : '.';
  return ':';
}
`;

/**
 * Whether a joint across the street is in this character, or -1: `s` is how far along it is and
 * `next` what a step along covers, both px. Needs `stroke`.
 */
export const jointGlsl = /* glsl */ `
int jointAt(float s, float next, vec2 dir) {
  float slab = ${float(CONCRETE.slab)} * u_perMeter, room = ${float(CONCRETE.room)} * next;
  if (2.0 * slab < room) return -1;
  float pitch = slab < room ? 2.0 * slab : slab;
  return stroke((fract(s / pitch) - 0.5) * pitch, dir);
}
`;
