import type { HoleHit } from './potholes';

/** How much of its way is left to what must come out on the far side, from under the whole vehicle. */
const UNDER = 0.75;

/**
 * How far the water out of a pothole goes to the left and to the right of its middle, as the wheel
 * went, m, and where it can be seen from: beside the vehicle, which covers whatever starts under it.
 */
export function flungTo(
  { width }: { width: number },
  { reach, sides = [0, 0] }: Pick<HoleHit, 'reach' | 'sides'>,
): { from: [left: number, right: number]; to: [left: number, right: number] } {
  const flies = reach - width / 2,
    far = Math.max(...sides);
  const to = sides.map(
    (side) =>
      Math.max(side, width / 2) + flies * (side === far && sides[0] !== sides[1] ? UNDER : 1),
  );
  return { from: [...sides], to: to as [number, number] };
}
