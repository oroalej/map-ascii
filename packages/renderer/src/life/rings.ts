/**
 * What breaks the surface of water and wet streets (SPEC.md §4), in the map's own characters:
 * raindrops, fish, and the rings that open round both. All of it follows from the place and the
 * time, so nothing is kept between frames. `ringGlsl` is the shaders' twin of these functions.
 */
import { cellHash } from '../glyphs/select';

export const RINGS = {
  /** How much taller than wide a character is. */
  aspect: 1.8,
  /** How fast a ring opens, characters a second: of a drop, a fish and the visitor's pointer. */
  drop: 2.2,
  fish: 1.6,
  pointer: 3,
} as const;

/** One drop at most in each block of 8 by 4 characters, every `period` seconds. */
export const DROPS = {
  block: [3, 2],
  period: 1.3,
  /** The blocks a drop falls in at full rain. */
  share: 0.75,
  /** How long its ring lasts on water, and its splash on a street, s. */
  ring: 0.95,
  splash: 0.42,
} as const;

/** One fish in each block of 32 by 16 characters, every `period` seconds: `~0>`, then its ring. */
export const LEAPS = { block: [5, 4], period: 90, out: 0.7, ring: 2 } as const;

/**
 * What of a ring lies `dx` columns and `dy` rows from its middle, or null: `.`, `o` and `( )`, empty
 * inside, then wider ones with what they opened over in them.
 */
export function ringPart(dx: number, dy: number, radius: number): string | null {
  const [x, y] = [Math.abs(dx), Math.abs(dy) * RINGS.aspect];
  const off = Math.hypot(x, y);
  if (radius < 0.5) return off < 0.5 ? (radius < 0.25 ? '.' : 'o') : null;
  if (Math.abs(off - radius) >= 0.5) return off < radius && radius < 1.5 ? ' ' : null;
  if (y < 0.5 * x) return dx < 0 ? '(' : ')';
  return x < 0.5 * y ? '-' : dy < 0 ? '.' : "'";
}

/** Goes over the characters of a ring, by how many columns and rows from its middle each is. */
export function eachOfRing(radius: number, mark: (part: string, dx: number, dy: number) => void) {
  const [cols, rows] = [Math.ceil(radius), Math.ceil(radius / RINGS.aspect)];
  for (let dy = -rows; dy <= rows; dy++)
    for (let dx = -cols; dx <= cols; dx++) {
      const part = ringPart(dx, dy, radius);
      if (part) mark(part, dx, dy);
    }
}

/** Where this character is from what happened last in its block, and how long ago that was, s. */
export type Happened = { dx: number; dy: number; age: number; hash: number };

/** The last thing in the block of `at`: each `period` it is elsewhere, `room` away from the rim. */
function lastIn(
  at: readonly [number, number],
  time: number,
  { block: [bx, by], period }: { block: readonly [number, number]; period: number },
  room: readonly [number, number, number, number],
): Happened {
  const [x, y] = [at[0] >> bx, at[1] >> by];
  const beat = time / period + (cellHash(x, y) & 255) / 256;
  const turn = Math.floor(beat);
  const hash = cellHash(x + turn * 7919, y + turn * 104729);
  const [left, wide, top, tall] = room;
  return {
    dx: at[0] - (x << bx) - left - (hash & wide),
    dy: at[1] - (y << by) - top - ((hash >>> 4) & tall),
    age: (beat - turn) * period,
    hash,
  };
}

/** The last drop in the block of `at`, or null where none fell. */
export function dropAt(at: readonly [number, number], time: number, rain: number): Happened | null {
  const drop = lastIn(at, time, DROPS, [2, 3, 1, 1]);
  return ((drop.hash >>> 8) & 255) / 256 < rain * DROPS.share ? drop : null;
}

/** The last fish in the block of `at`. */
export const leapAt = (at: readonly [number, number], time: number): Happened =>
  lastIn(at, time, LEAPS, [6, 15, 4, 7]);

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Needs `cellHashGlsl` before it, and to go through `letters`. */
export const ringGlsl = /* glsl */ `
int ringPart(vec2 away, float radius) {
  vec2 off = abs(away) * vec2(1.0, ${float(RINGS.aspect)});
  float far = length(off);
  if (radius < 0.5) return far < 0.5 ? (radius < 0.25 ? '.' : 'o') : -1;
  if (abs(far - radius) >= 0.5) return far < radius && radius < 1.5 ? ' ' : -1;
  return off.y < 0.5 * off.x ? (away.x < 0.0 ? '(' : ')') : off.x < 0.5 * off.y ? '-' : away.y < 0.0 ? '.' : ''';
}
// What happened last in the block of this character, somewhere else each time: how far from here,
// in characters, and in z how long ago, s.
vec3 lastIn(ivec2 at, ivec2 size, float period, ivec4 room, out uint hash) {
  ivec2 block = at >> size;
  float beat = u_time / period + float(cellHash(block) & 255u) / 256.0;
  int turn = int(floor(beat));
  hash = cellHash(block + turn * ivec2(7919, 104729));
  ivec2 to = (block << size) + room.xz + (ivec2(int(hash), int(hash >> 4u)) & room.yw);
  return vec3(at - to, fract(beat) * period);
}
// The last drop, long ago where none fell.
vec3 dropAt(ivec2 at, float rain) {
  uint hash;
  vec3 drop = lastIn(at, ivec2(${DROPS.block.join(', ')}), ${float(DROPS.period)}, ivec4(2, 3, 1, 1), hash);
  return float((hash >> 8u) & 255u) / 256.0 < rain * ${float(DROPS.share)} ? drop : vec3(99.0);
}
// The last fish, and which way it swam: 1 to the right, -1 to the left.
vec4 leapAt(ivec2 at) {
  uint hash;
  vec3 leap = lastIn(at, ivec2(${LEAPS.block.join(', ')}), ${float(LEAPS.period)}, ivec4(6, 15, 4, 7), hash);
  return vec4(leap, (hash >> 8u & 1u) == 0u ? 1.0 : -1.0);
}
`;
