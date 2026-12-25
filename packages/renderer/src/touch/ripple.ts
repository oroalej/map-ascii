/**
 * A click on the rainwater that runs down a street (runoff/): a plop, and the rings that open round
 * it drift off with the water, no wider than its street. No fish comes up here.
 */
import type { StreamHere } from '../runoff/reach';
import type { Pen, Touch } from './touches';
import { OPENED, plop, rings } from './water';

/** The pale foam of the streams' own waves (runoff/shader.ts `LOOK`). */
const FOAM = 0xf5f0de;

/** How fast the rings go, m/s, `wide` meters to a character: like the threads beside them (`speedOf` there). */
const driftOf = (slope: number, wide: number) =>
  Math.min((0.35 + 0.24 * Math.sqrt(Math.max(slope, 1))) * Math.max(1, 2 * wide) ** 0.8, 8 * wide);

export const ripple = (
  at: Touch['at'],
  { way: [east, south], slope, half, aside }: Pick<StreamHere, 'way' | 'slope' | 'half' | 'aside'>,
): Touch => ({
  at,
  seconds: OPENED,
  layer: 'ground',
  draw(pen: Pen) {
    const { age, wide, tall, mark } = pen;
    const gone = driftOf(slope, wide) * age;
    // From far up the street is hardly wider than the click.
    const room = Math.max(half, wide);
    const drifting: Pen['mark'] = (glyph, across, down, color) => {
      const [x, y] = [across * wide, down * tall];
      if (Math.abs(aside + east * y - south * x) > room) return;
      mark(glyph, across + (east * gone) / wide, down + (south * gone) / tall, color);
    };
    rings({ ...pen, mark: drifting }, FOAM);
    plop(pen, FOAM);
  },
});
