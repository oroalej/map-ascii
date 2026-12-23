import type { PlaySteer } from '@atlas/renderer';

/** Shares of the pad's radius: nothing is asked for up to the first, and all speed from the second. */
export const PAD_DEAD = 0.15;
export const PAD_FAST = 0.85;
/** So little aside, as a share of the way, is meant to be straight: no thumb points exactly up. */
const PAD_STRAIGHT = 0.2;

/**
 * What a thumb `dx` px right of and `dy` px below the middle of a round pad asks for. Full stride
 * comes just before the rim, where it turns `fast`; the thumb may slide out past it.
 */
export function padSteer(
  dx: number,
  dy: number,
  radius: number,
  by: PlaySteer['by'],
): PlaySteer | null {
  const away = Math.hypot(dx, dy);
  const far = away / radius;
  if (!(far > PAD_DEAD)) return null;
  const aside = (d: number) => Math.sign(d) * Math.max(0, Math.abs(d) - PAD_STRAIGHT * away);
  const x = aside(dx),
    y = aside(-dy);
  const long = Math.hypot(x, y);
  const stride = Math.min(1, (far - PAD_DEAD) / (PAD_FAST - PAD_DEAD));
  // No -0, which nobody could tell from 0.
  return { x: (x / long) * stride || 0, y: (y / long) * stride || 0, by, fast: far >= PAD_FAST };
}
