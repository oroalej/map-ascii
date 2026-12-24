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

  // The days of the fiesta.
  ['light-arches', 'Arches of lamps over the street (simulated)', '*@*', 0xffc43a],
  ['musiko', 'Fiesta brass band and its followers (simulated)', '8o8', 0xffc23c],
  ['dancers', 'Street dancers and their public (simulated)', '(@)', 0xffd23f],
  ['concert', 'Evening show on the plaza (simulated)', '=*=', 0xff5ab0],
  ['vigil', 'Procession with candles (simulated)', 'o*o', 0xffb040],
  ['perya', 'Carnival rides, booths and visitors (simulated)', '*@*', 0xff6a5a],
];
