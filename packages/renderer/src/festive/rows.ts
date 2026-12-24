/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // The streets' processions and their Masses.

  // The parade.

  // The river's procession.
  ['river-barge', 'Barge with the image (simulated)', '#+#', 0xffd060],
  ['river-boats', 'Boats of the procession (simulated)', '0@0', 0xffd21f],
  ['river-candles', 'Candles on the river (simulated)', '~*~', 0xffb040],
  ['river-lights', 'Lights on its banks (simulated)', '*v*', 0xffe0a0],

  // Christmas.

  // New Year.

  // All Saints and All Souls.

  // The days of the fiesta.
];
