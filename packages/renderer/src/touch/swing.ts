/** How the shadow of a tree the visitor shakes (tree.ts) swings: softly, and no two boughs as one. */
import type { Grid, GridPlacement, View } from '../grid';
import { SWINGS } from '../shaders/lean';
import { CAST } from '../shaders/shadows';
import type { LiveTouch } from './touches';

/** What it swings by at the rim, m, and at least so many characters, but no more of its radius than this. */
const FAR = { meters: 1.3, characters: 1.6, share: 0.4 } as const;
/**
 * The crown jumps as it is clicked, but its shadow is out of the hand's reach: it goes by the middle
 * of the last so many moments, s apart, and some of its boughs are later than others, s.
 */
const EASE = { moments: 4, apart: 0.025, late: 0.07 } as const;

/** How far a crown's shadow leans `age` s after the click, -1 to 1, coming from rest. */
export function eased(shake: (age: number) => number, age: number): number {
  let sum = 0;
  for (let i = 0; i < EASE.moments; i++) {
    const then = age - i * EASE.apart;
    if (then > 0) sum += shake(then);
  }
  return sum / EASE.moments;
}

/**
 * What `leanGlsl` asks for: where the shadow of each lies, canvas px, how far it reaches along the
 * way it falls and across; and how far its boughs swing now and those that are late, px.
 */
export function swingUniforms(
  touches: readonly LiveTouch[] = [],
  { placement, grid, view }: { placement: GridPlacement; grid: Grid; view: View },
  [fallX, fallY, ratio]: readonly [number, number, number],
  perMeter: number,
  wide: number,
) {
  const [u_swings, u_swung]: [number[], number[]] = [[], []];
  for (let i = touches.length - 1; i >= 0 && u_swings.length < 4 * SWINGS; i--) {
    const { shake, crown, age } = touches[i]!;
    if (!shake || !crown) continue;
    const [col, row] = placement.toCell(...crown.at);
    const [x, y] = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
    const { radius } = crown;
    const falls = ratio * crown.high;
    // As it is cast: all of a palm's leaves are at its top.
    const [middle, deep] = crown.palm ? CAST.palm : CAST.crown;
    const off = falls * middle * perMeter;
    const long = Math.hypot(radius, deep * falls);
    u_swings.push(x + fallX * off, y + fallY * off, long * perMeter, radius * perMeter);
    const far = Math.min(
      Math.max(FAR.meters * perMeter, FAR.characters * wide),
      FAR.share * radius * perMeter,
    );
    u_swung.push(far * eased(shake, age), far * eased(shake, age - EASE.late));
  }
  while (u_swings.length < 4 * SWINGS) u_swings.push(0, 0, 0, 0);
  while (u_swung.length < 2 * SWINGS) u_swung.push(0, 0);
  return { u_swings, u_swung };
}
