/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // The streets' processions and their Masses.
  ['street-crowd', 'Crowd at an event (simulated)', '@#@', 0xe4ded4],
  ['street-kerchiefs', 'Handkerchiefs waved (simulated)', '"*%', 0xffffff],
  ['street-image', 'Image under the dome of its andas', '*O*', 0xffc832],
  ['street-petals', 'Petals thrown at a click (simulated)', "'*~", 0xffa6c4],
  ['street-altar', 'Altar of an open-air Mass', '=#=', 0xffd062],
  ['street-candles', 'Candles in the crowd (simulated)', "*'*", 0xffb63c],

  // The parade.
  ['parade-contingents', 'School contingents marching in step (simulated)', '@#@', 0xb9d78a],
  ['parade-bands', 'Marching bands and majorettes (simulated)', '=@O', 0xffc22e],
  ['parade-colors', 'Color guard with flags (simulated)', '@##', 0x5f86ff],
  ['parade-spectators', 'Rope and small flags along the parade (simulated)', '-/-', 0xffd23f],
  ['parade-stand', 'Reviewing stand (simulated)', '=h=', 0xf0f2ff],

  // The river's procession.
  ['river-candles', 'Candles on the river (simulated)', '~*~', 0xffb040],

  // Christmas.

  // New Year.

  // All Saints and All Souls.

  // The days of the fiesta.
];
