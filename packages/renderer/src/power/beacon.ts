/**
 * The amber light that turns on the roof of the crew's truck (storm/crew.ts): two beams, one behind
 * the other, that sweep over the ground and the walls round it. They are put into the light texture
 * like a vehicle's headlights (life/lights.ts `packBeams`).
 */
import { MERCATOR_METERS } from '@atlas/shared';
import { project, TILE_SIZE } from '../camera';
import { LampState, lightByte, type LightGrid } from '../life/lights';
import { BEACON_LIGHT } from './mark';

/** Where it is, and which way one of its beams points, radians from east toward south. */
export type Beacon = { at: readonly [number, number]; turn: number };

export const BEACON = {
  /** How far it reaches, m, how wide a beam is to either side, radians, and how bright. */
  reach: 15,
  half: 0.42,
  strength: 0.95,
} as const;

export function packBeacon(
  out: Uint8Array,
  { cols, rows, world }: Pick<LightGrid, 'cols' | 'rows' | 'world'>,
  { at, turn }: Beacon,
) {
  if (!world) return;
  const [sx, sy, ox, oy] = world;
  const { reach, half, strength } = BEACON;
  const [x, y] = project(at[0], at[1], 0);
  const meters = (MERCATOR_METERS * Math.cos((at[1] * Math.PI) / 180)) / TILE_SIZE;
  // Its place on the grid, and a cell's sides, m.
  const [cx, cy] = [x * sx - ox, y * sy - oy];
  const [wide, tall] = [meters / sx, meters / sy];
  const [across, down] = [reach / wide, reach / tall];
  const g = lightByte(LampState.beam, BEACON_LIGHT.seed);
  for (let r = Math.max(0, Math.floor(cy - down)); r < Math.min(rows, cy + down); r++)
    for (let c = Math.max(0, Math.floor(cx - across)); c < Math.min(cols, cx + across); c++) {
      const [east, south] = [(c + 0.5 - cx) * wide, (r + 0.5 - cy) * tall];
      const far = Math.hypot(east, south) / reach;
      if (far >= 1) continue;
      // How far off the nearer of the two beams, as a share of its width.
      const off = Math.abs(Math.sin(Math.atan2(south, east) - turn)) / Math.sin(half);
      if (off >= 1) continue;
      const value = Math.round(255 * strength * (1 - far) ** 0.6 * (1 - off * off));
      const i = (r * cols + c) * 4;
      if (out[i + 2] === 255 || value <= out[i]!) continue;
      out[i] = value;
      out[i + 1] = g;
      out[i + 3] = 255;
    }
}
