/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // The streets' processions and their Masses.

  // The parade.

  // The river's procession.
  ['river-candles', 'Candles on the river (simulated)', '~*~', 0xffb040],

  // Christmas.

  // New Year.

  // All Saints and All Souls.
  ['undas-candles', 'Candles on the graves (simulated)', "*'*", 0xffb347],
  ['undas-families', 'Families at the graves (simulated)', '(o)', 0xf2d6a8],
  ['undas-tents', 'Awnings for the night (simulated)', '#=#', 0x3f82ee],
  ['undas-blessing', 'Blessing of the graves (simulated)', '+*+', 0xffe08a],
  ['undas-stands', 'Candle and flower stands (simulated)', '%@%', 0xff8fb4],

  // The days of the fiesta.
];
