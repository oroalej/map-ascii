/**
 * The light that a house fire throws round it at night: on the ground, the street and the roofs next
 * to it. It is put into the light texture like the other lights (life/lights.ts), and the shaders know
 * it by its seed (power/mark.ts), so only the characters that are there take its color. It stays what
 * it is in a brownout, and no lamp comes on by it.
 */
import { MERCATOR_METERS } from '@atlas/shared';
import { project, TILE_SIZE } from '../camera';
import { groundLight, luxOf, SEEN, seenOf, SOURCES } from '../life/light-sources';
import { LampState, lightByte, type LightGrid } from '../life/lights';
import { sample } from '../life/random';
import { FIRE_LIGHT } from '../power/mark';
import type { FireLight } from './blaze';

export const GLOW = {
  /** It breathes: from one strength to the next in so many s, and by at most this share of it. */
  breath: 0.9,
  by: 0.12,
} as const;

/** How strongly it burns right now, as a share: it goes from one hashed step to the next without a jump. */
export function breathAt(time: number): number {
  const at = time / GLOW.breath;
  const step = Math.floor(at);
  const share = at - step;
  const [from, to] = [sample(0, step, 41), sample(0, step + 1, 41)];
  return 1 + GLOW.by * (2 * (from + (to - from) * share * share * (3 - 2 * share)) - 1);
}

/** Its light at Life's `time`, s. */
export const breathing = (light: FireLight, time: number): FireLight => ({
  ...light,
  strength: (light.strength * breathAt(time)) / (1 + GLOW.by),
});

/** Puts it among the lights that are there already, but before a brownout's marks (power/pack.ts). */
export function packFire(
  out: Uint8Array,
  { cols, rows, world }: Pick<LightGrid, 'cols' | 'rows' | 'world'>,
  { at, reach, strength }: FireLight,
) {
  if (!world) return;
  const [sx, sy, ox, oy] = world;
  const [x, y] = project(at[0], at[1], 0);
  const meters = (MERCATOR_METERS * Math.cos((at[1] * Math.PI) / 180)) / TILE_SIZE;
  // Its place on the grid, and how far it reaches there.
  const [cx, cy] = [x * sx - ox, y * sy - oy];
  const [across, down] = [(reach / meters) * sx, (reach / meters) * sy];
  const g = lightByte(LampState.beam, FIRE_LIGHT.seed);
  for (let r = Math.max(0, Math.floor(cy - down)); r < Math.min(rows, cy + down); r++)
    for (let c = Math.max(0, Math.floor(cx - across)); c < Math.min(cols, cx + across); c++) {
      const far = reach * Math.hypot((c + 0.5 - cx) / across, (r + 0.5 - cy) / down);
      const lux = strength * groundLight(SOURCES.house, far);
      const i = (r * cols + c) * 4;
      // A lamp's head keeps its own.
      if (far >= reach || lux < SEEN.from || out[i + 2] === 255) continue;
      const there = luxOf(out[i]! / 255);
      out[i] = Math.round(255 * seenOf(there + lux));
      // The color is that of whatever gives more.
      if (lux > there) out[i + 1] = g;
      out[i + 3] = 255;
    }
}
