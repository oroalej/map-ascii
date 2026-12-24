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
  ['new-year-fires', 'Fountains, trumpillo and sparklers (simulated)', '+@*', 0xffc24a],
  ['new-year-string', 'Firecrackers and their red paper (simulated)', '#*,', 0xf0504a],
  ['new-year-horns', 'Families with torotot and pots (simulated)', 'o<)', 0xffd23c],
  ['new-year-fruits', 'Tables with twelve round fruits (simulated)', 'Oo0', 0xff9a30],
  ['new-year-stalls', 'Stalls with horns and round fruits (simulated)', '#=O', 0xf05048],
  ['new-year-sweepers', 'Sweeping up after the night (simulated)', 'o/%', 0xe0b868],

  // All Saints and All Souls.

  // The days of the fiesta.
];
