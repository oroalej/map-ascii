/**
 * How far a paddy's work has got, and where whoever does it stands then: the same sum for the ground
 * (`frontGlsl`) and for people and animals, so what is dug, planted or cut is always right behind
 * them. All of it in a plot's own coordinates, m along and across.
 */
import { float } from '../shaders/float';
import type { Spot } from './land';

export const Front = {
  /** All of the plot is still, or already, as it was. */
  none: 0,
  /** Water, from the corner with the gate. */
  flow: 1,
  /** Lane by lane, up one and down the next. */
  lanes: 2,
  /** Everywhere at once, a character here and there: how a field forgets. */
  settle: 3,
} as const;
export type Front = (typeof Front)[keyof typeof Front];

/** Where in a plot the work starts: from its far end or side, rather than from its near corner. */
export type Corner = readonly [along: boolean, across: boolean];

/** A lane this wide or more takes in the whole plot, m: the ground is told of no wider one (plots.ts). */
export const WHOLE = 15;
/** How many lanes of about `lane` m a plot takes, and how wide each really is. */
export function lanesOf([, across]: Spot, lane: number): { count: number; wide: number } {
  const count = lane >= WHOLE ? 1 : Math.max(1, Math.round(across / lane));
  return { count, wide: across / count };
}

/** Where the work is, `done` 0-1 of the way through the plot, and which way along it heads. */
export function laneAt(
  size: Spot,
  lane: number,
  corner: Corner,
  done: number,
): { at: Spot; way: 1 | -1; lane: number; along: number } {
  const { count, wide } = lanesOf(size, lane);
  const gone = Math.min(Math.max(done, 0), 1) * count;
  const which = Math.min(count - 1, Math.floor(gone));
  const along = gone - which;
  const back = !!(which & 1) !== corner[0];
  const across = (which + 0.5) * wide;
  return {
    at: [(back ? 1 - along : along) * size[0], corner[1] ? size[1] - across : across],
    way: back ? -1 : 1,
    lane: which,
    along: along * size[0],
  };
}

/** How ragged the edge of the water is, as a share of the plot. */
export const RAGGED = 0.16;
/** How far the water has come, as a share of the plot, once it is `done`. */
export const reach = (done: number) => done * (Math.SQRT2 + 2 * RAGGED) - RAGGED;

/**
 * Whether the work has been at `p`, m into a plot of `size`; `done` 0-1, `lane` m, and `grain` 0-1 of
 * the character's own; `rough` -1 to 1 makes the water's edge ragged. Twin of `laneAt`.
 */
export const frontGlsl = /* glsl */ `
bool worked(vec2 p, vec2 size, int front, bvec2 corner, float lane, float done, float grain, float rough) {
  if (front == ${Front.none}) return done > 0.5;
  // Of 256 grains the last is 1, and it is no exception once all is done.
  if (front == ${Front.settle}) return done >= 1.0 || grain < done;
  p = mix(p, size - p, vec2(corner));
  if (front == ${Front.flow})
    return length(p / size) + rough * ${float(RAGGED)} < done * ${float(Math.SQRT2 + 2 * RAGGED)} - ${float(RAGGED)};
  float count = lane >= ${float(WHOLE)} ? 1.0 : max(1.0, floor(size.y / lane + 0.5));
  float gone = clamp(done, 0.0, 1.0) * count, mine = min(count - 1.0, floor(p.y / size.y * count));
  float along = mod(mine, 2.0) > 0.5 ? size.x - p.x : p.x;
  return mine < floor(gone) || (mine == floor(gone) && along < fract(gone) * size.x);
}
`;
