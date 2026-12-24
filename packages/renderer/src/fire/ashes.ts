/**
 * What the fire has eaten of the roof, seen from above: a black hole with charred beams across it,
 * gray ash, and sheets of iron that buckled and rusted at its rim. It spreads from where the fire
 * began, is dark while it is wet, and in the end the roof is back, a character here and there.
 */
import { noise } from '../scenes/noise';
import type { Blaze } from './blaze';
import { type Cells, mixed, Over } from './cells';
import { spotsOf } from './roof';
import type { View } from './view';

const ASHES = {
  /** How broad its rim is, and how far the soot reaches round that, as shares of the roof. */
  rim: 0.1,
  soot: 0.16,
  /** How much darker it is wet, and how much is lifted out of the dark at night. */
  wet: 0.4,
  night: 0.4,
  /** Nothing is as black as a hole: hardly to be seen, but the roof does not show through it. */
  hole: [0x1c1613],
  beams: [0x8f6a4e, 0x6b4e3d],
  walls: [0x7d746c, 0x5a524c],
  ash: [0xa39d95, 0x736d66],
  heaps: [0x6a635d, 0x524c47],
  rust: [0xb5653a, 0x8a4a2a],
  black: [0x453d38],
  puddle: [0x5f7f96],
} as const;

export function drawAshes(cells: Cells, blaze: Blaze, { night }: View) {
  const { burnt, wet, faded } = blaze;
  if (burnt <= 0) return;
  const light = (1 - ASHES.wet * wet) * (1 + ASHES.night * night);
  for (const spot of spotsOf(blaze, cells.wide, cells.tall)) {
    const { col, row, dice } = spot;
    const since = burnt - spot.turn;
    // Which one goes first in the end has nothing to do with how it looks.
    const other = (dice * 97) % 1;
    if (spot.inside < 0 || since < -ASHES.soot || other < faded) continue;
    const set = (glyphs: string, colors: readonly number[], pick = dice) =>
      cells.set(col, row, glyphs[Math.floor(pick * glyphs.length)]!, mixed(0, colors[Math.floor(dice * 1000) % colors.length]!, light), Over.ash); // prettier-ignore
    const heap = noise(spot.x * 0.8 + 70, spot.y * 0.8 + 70, 3);
    if (since < 0) {
      if (dice < 0.75 * (1 + since / ASHES.soot)) set(':;', ASHES.black);
    } else if (since < ASHES.rim) set('~w^=', ASHES.rust, other);
    else if (spot.wall && dice > 0.1) set('#', ASHES.walls);
    else if (spot.beam && dice > 0.12) set(spot.beam, ASHES.beams);
    else if (wet > 0.15 && other < 0.2 * wet) set('~', ASHES.puddle);
    else if (heap > 0.64) set('%&', ASHES.heaps);
    else if (heap > 0.36 && other < 1.2 * heap) set('.:,;', ASHES.ash);
    else set('.', ASHES.hole);
  }
}
