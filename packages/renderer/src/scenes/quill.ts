import { sprite } from './sprite';
import type { Plan, Stage } from './stage';

/** A goose feather cut to a pen: its tip is at the lower left. */
const FEATHER: Plan = {
  glyphs: [
    '          ,#',
    '        ,#%#',
    '      ,#%/#/',
    '    ,#%/##/ ',
    '   ,#%/##/  ',
    '   #%/##/   ',
    '  ,%/#/     ',
    '  //        ',
    ' //         ',
    '/           ',
  ],
  parts: [
    '         _ss',
    '       _ssps',
    '     _sspqd_',
    '   _sspqdd_ ',
    '  _sspqdd_  ',
    '  _spqdd_   ',
    '  _pqd_     ',
    ' _qq_       ',
    '_nn_        ',
    'n_          ',
  ],
  inks: { s: 0xffffff, p: 0xdfe8f5, q: 0xc9a86a, d: 0x8fa3c4, n: 0xffe2a0 },
};

/** A quill whose tip is at a character; `lift` rows above the paper between two words. */
export const drawQuill = (stage: Stage, col: number, row: number, lift = 0) =>
  sprite(stage, FEATHER, col, row - FEATHER.glyphs.length + 1 - lift);
