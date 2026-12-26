/** What the legend says of today's events and seasons, a row each (legend.ts): in the canvas's own code. */
import type { FestiveSeen } from './types';

export type FestiveRow = readonly [name: FestiveSeen, label: string, glyphs: string, color: number];

export const FESTIVE: readonly FestiveRow[] = [
  // Any of them in the rain.
  ['umbrellas', 'Umbrellas and raincoats over a crowd (simulated)', '(*)', 0x6f94d0],
  ['tents', 'Canvas stretched against the rain (simulated)', '=#=', 0x5a8fd8],

  // The school year.
  ['assembly-rows', 'Pupils lined up for the flag ceremony (simulated)', '@#@', 0xf6f8fc],
  ['assembly-flag', 'Flag raised at a school (simulated)', '>#=', 0x5a8cff],

  ['meet-crowd', 'Packed grandstand on a meet day (simulated)', 'oYo', 0xffd93c],
  ['meet-teams', 'Teams in their school colors (simulated)', '>@#', 0x5a9cff],
  ['meet-runners', 'Runners in a race (simulated)', '/@#', 0xff5a4e],

  ['practice-joggers', 'Joggers and walkers on a running track (simulated)', 'ooo', 0x7fd0ff],
  ['practice-class', 'Physical education class on a school field (simulated)', '#@#', 0xffe066],
  ['practice-game', 'Football game on a school field (simulated)', 'o*o', 0xff5a4e],

  // On the mountain.
  ['climb-tents', 'Tents at a camp on the mountain (simulated)', '(X)', 0xffb04a],
  ['climb-lamps', 'Headlamps on the trail (simulated)', '*:.', 0xfff0b8],
  ['climb-hikers', 'Hikers and their guides (simulated)', '#o#', 0xff7a4a],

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
  ['river-barge', 'Barge with both images (simulated)', '#O#', 0xffd060],
  ['river-boats', 'Boats that tow and escort it (simulated)', '0@0', 0xffd21f],
  ['river-candles', 'Candles in hands (simulated)', '***', 0xffb040],
  ['river-kerchiefs', 'White handkerchiefs (simulated)', '~v~', 0xfffaf0],
  ['river-own', 'Your candle on the water (simulated)', '(*)', 0xffd070],
  ['river-fireworks', 'Fireworks at the landing (simulated)', '+*+', 0xffd060],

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
  ['new-year-fires', 'Fountains, trumpillo and sparklers (simulated)', '+@*', 0xffc24a],
  ['new-year-string', 'Firecrackers and their red paper (simulated)', '#*,', 0xf0504a],
  ['new-year-horns', 'Families with torotot and pots (simulated)', 'o<)', 0xffd23c],
  ['new-year-fruits', 'Tables with twelve round fruits (simulated)', 'Oo0', 0xff9a30],
  ['new-year-stalls', 'Stalls with horns and round fruits (simulated)', '#=O', 0xf05048],
  ['new-year-sweepers', 'Sweeping up after the night (simulated)', 'o/%', 0xe0b868],

  // All Saints and All Souls.
  ['undas-candles', 'Candles on the graves (simulated)', "*'*", 0xffb347],
  ['undas-families', 'Families at the graves (simulated)', '(o)', 0xf2d6a8],
  ['undas-tents', 'Awnings for the night (simulated)', '#=#', 0x3f82ee],
  ['undas-blessing', 'Blessing of the graves (simulated)', '+*+', 0xffe08a],
  ['undas-stands', 'Candle and flower stands (simulated)', '%@%', 0xff8fb4],

  // The days of the fiesta.
  ['light-arches', 'Arches of lamps over the street (simulated)', '*@*', 0xffc43a],
  ['corps', 'Drum and xylophone corps (simulated)', 'o=o', 0x5ad0ff],
  ['dancers', 'Street dancers and their public (simulated)', '(@)', 0xffd23f],
  ['concert', 'Festival stage and food stalls (simulated)', '=*=', 0xff5ab0],
  ['vigil', 'Procession with candles (simulated)', 'o*o', 0xffb040],
];
