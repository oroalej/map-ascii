import type { PlaySteer } from '@atlas/renderer';

/** Shares of the pad's radius: nothing is asked for up to the first, and all speed from the second. */
export const PAD_DEAD = 0.15;
export const PAD_FAST = 0.85;

/**
 * Where a thumb `dx` px right of and `dy` px below the middle of a round pad asks to go. Full
 * stride comes just before the rim, where it turns `fast`; the thumb may slide out past it.
 */
export function padSteer(dx: number, dy: number, radius: number): PlaySteer | null {
  const away = Math.hypot(dx, dy);
  const far = away / radius;
  if (!(far > PAD_DEAD)) return null;
  const stride = Math.min(1, (far - PAD_DEAD) / (PAD_FAST - PAD_DEAD)) / away;
  return { x: dx * stride, y: 0 - dy * stride, by: 'aim', fast: far >= PAD_FAST };
}
