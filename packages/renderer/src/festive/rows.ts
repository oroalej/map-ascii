/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // The streets' processions and their Masses.

  // The parade.

  // The river's procession.
  ['river-candles', 'Candles on the river (simulated)', '~*~', 0xffb040],

  // Christmas.
  ['parols', 'Star lanterns at gates and over streets (simulated)', '>*<', 0xff6a50],
  ['christmas-lights', 'Strings of Christmas bulbs (simulated)', '*o*', 0xffcf3a],
  ['christmas-tree', 'Christmas tree with its garland (simulated)', '&@&', 0x4fd070],
  ['carolers', 'Children who sing from gate to gate (simulated)', 'o*o', 0xffe08a],
  ['pastoras', 'Pastoras who dance under arches of flowers (simulated)', '*@*', 0xff7ab8],
  ['dawn-mass', 'With lights to the dawn Mass (simulated)', '*o*', 0xffb050],
  ['rice-cakes', 'Rice cakes baked over charcoal (simulated)', '~*~', 0xff8a30],
  ['crib', 'Crib of the Nativity (simulated)', '/^\\', 0xe0b468],
  ['christmas-feast', 'Families at their Christmas Eve feast (simulated)', 'o#o', 0xfff4d6],

  // New Year.

  // All Saints and All Souls.

  // The days of the fiesta.
];
