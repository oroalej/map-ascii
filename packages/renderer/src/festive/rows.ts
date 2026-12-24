/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // The streets' processions and their Masses.

  // The parade.

  // The river's procession.
  ['river-barge', 'Barge with both images (simulated)', '#O#', 0xffd060],
  ['river-boats', 'Boats that tow and escort it (simulated)', '0@0', 0xffd21f],
  ['river-candles', 'Candles in hands (simulated)', '***', 0xffb040],
  ['river-kerchiefs', 'White handkerchiefs (simulated)', '~v~', 0xfffaf0],
  ['river-own', 'Your candle on the water (simulated)', '(*)', 0xffd070],
  ['river-fireworks', 'Fireworks at the landing (simulated)', '+*+', 0xffd060],

  // Christmas.

  // New Year.

  // All Saints and All Souls.

  // The days of the fiesta.
];
