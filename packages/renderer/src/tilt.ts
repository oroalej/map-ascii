/**
 * The tilt (SPEC.md §3): straight down in the middle of the screen, and from the side the more the
 * farther from it, as a camera over the city sees it. The ground stays where it is, and what stands on
 * it leans away from the middle with its height: shaders/tilt.ts, and `liftOf` for the CPU.
 */
import { characterMeters, ramp } from './characters';
import { metersPerCssPx, type View } from './grid';

export const TILT = {
  /** It goes as a character comes to cover this much ground, m: houses are blocks by then. */
  fades: [1.6, 3.2],
  /** A meter counts as so many, as on a relief map. */
  relief: 1.5,
  /**
   * And a building's lower meters as so many more, which fade out this high up, m: from as far as a
   * street is seen from, a house of 4 m would show one character of wall, and now has room for a door.
   */
  walls: [12, 3],
  /** What is higher leans no farther, m, or it would lie over whole blocks. */
  tallest: 30,
  /** Nothing goes farther out than this share of the way it is seen at, as on a phone from close by. */
  most: 0.6,
} as const;
/** Off or on: how far from straight down (0) to level (100) the corners are seen, %. */
export type TiltChoice = 0 | 15;

export type Tilt = {
  /** The middle of the screen, canvas px. */
  middle: readonly [number, number];
  /** One over how high the eye is, m: what counts as a meter high is seen by this share of its way too far out. */
  each: number;
};

/** How high a building of so many m counts as (`TILT.relief`, `TILT.walls`), and what is on a wall that high up. */
export const raisedOf = (height: number) => aloftOf(Math.min(height, TILT.tallest));
/** The same for what is up in the air, which has no height it stops at: smoke over the roofs. */
export const aloftOf = (height: number) =>
  height * (TILT.relief + TILT.walls[0] / (height + TILT.walls[1]));

/**
 * Whether people whose head is seen so far from their feet stand upright on the screen, or as good as.
 * Anybody else would lie there or stand on their head, so one looks down on them from above instead.
 */
export const isUpright = (across: number, down: number) => 1.4 * -down >= Math.abs(across);

/** How high up a wall counts as so high (`raisedOf` turned round), m. */
export function heightOf(raised: number): number {
  const [more, soon] = TILT.walls;
  const by = TILT.relief * soon + more - raised;
  return (Math.sqrt(by * by + 4 * TILT.relief * soon * raised) - by) / (2 * TILT.relief);
}

/** The tilt of a view, or none where it would move nothing. */
export function tiltOf(
  choice: number,
  { camera, dpr, width, height }: Pick<View, 'camera' | 'dpr' | 'width' | 'height'>,
): Tilt | undefined {
  const share = 1 - ramp(characterMeters(camera), TILT.fades);
  if (choice <= 0 || share <= 0) return undefined;
  const steep = Math.tan(((choice / 100) * Math.PI) / 2) * share;
  const perMeter = dpr / metersPerCssPx(camera);
  const middle = [width / 2, height / 2] as const;
  return { middle, each: (steep * perMeter) / Math.hypot(...middle) };
}

/** How far what counts as so high over this place on the ground is seen from it, canvas px. */
export function liftOf(
  { middle, each }: Tilt,
  [x, y]: readonly [number, number],
  raised: number,
): [number, number] {
  const share = Math.min(each * raised, TILT.most);
  const out = share / (1 - share);
  return [(x - middle[0]) * out, (y - middle[1]) * out];
}

/** The other way round: over which place on the ground it is, if what counts as so high is seen there. */
export function underAt(
  { middle, each }: Tilt,
  [x, y]: readonly [number, number],
  raised: number,
): [number, number] {
  const stays = 1 - Math.min(each * raised, TILT.most);
  return [middle[0] + (x - middle[0]) * stays, middle[1] + (y - middle[1]) * stays];
}

/** How many times larger what counts as so high is seen: it is as much nearer to the eye. */
export function growthAt({ each }: Tilt, raised: number): number {
  return 1 + liftOf({ middle: [0, 0], each }, [1, 0], raised)[0];
}

/** Where on the canvas what counts as so high over a place is seen, px. */
export function seenAt(
  tilt: Tilt | undefined,
  at: readonly [number, number],
  raised = 0,
): readonly [number, number] {
  if (!tilt || !raised) return at;
  const [x, y] = liftOf(tilt, at, raised);
  return [at[0] + x, at[1] + y];
}
