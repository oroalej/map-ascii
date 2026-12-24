/**
 * The tilt (SPEC.md §3): straight down in the middle of the screen, and from the side the more the
 * farther from it, as a camera over the city sees it. The ground stays where it is, and what stands on
 * it leans away from the middle with its height: shaders/tilt.ts, and `liftOf` for the CPU.
 */
import { characterMeters, ramp } from './characters';
import { metersPerCssPx, type View } from './grid';

export const TILT = {
  /** What the menu offers: how far from straight down (0) to level (100) the corners are seen, %. */
  choices: [0, 15, 30],
  /** It goes as a character comes to cover this much ground, m: houses are blocks by then. */
  fades: [1.6, 3.2],
  /** A meter counts as so many, as on a relief map: a low house would hardly show a wall. */
  relief: 1.5,
  /** What is higher leans no farther, m, or it would lie over whole blocks. */
  tallest: 30,
  /** Nothing goes farther out than this share of the way it is seen at, as on a phone from close by. */
  most: 0.6,
} as const;
export type TiltChoice = (typeof TILT.choices)[number];

export type Tilt = {
  /** The middle of the screen, canvas px. */
  middle: readonly [number, number];
  /** `relief` over how high the eye is, m: what is a meter high is seen by this share of its way too far out. */
  each: number;
};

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
  return { middle, each: (TILT.relief * steep * perMeter) / Math.hypot(...middle) };
}

/** How far a point so high over this place on the ground is seen from it, canvas px. */
export function liftOf(
  { middle, each }: Tilt,
  [x, y]: readonly [number, number],
  height: number,
): [number, number] {
  const share = Math.min(each * Math.min(height, TILT.tallest), TILT.most);
  const out = share / (1 - share);
  return [(x - middle[0]) * out, (y - middle[1]) * out];
}

/** Where on the canvas what is so high over a place is seen, px. */
export function seenAt(
  tilt: Tilt | undefined,
  at: readonly [number, number],
  height = 0,
): readonly [number, number] {
  if (!tilt || !height) return at;
  const [x, y] = liftOf(tilt, at, height);
  return [at[0] + x, at[1] + y];
}
