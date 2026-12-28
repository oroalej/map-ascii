/**
 * What stands on posts, stands round a yard or rises on a building site, as pictures for its flat pieces
 * (drawings/upright.ts): each large, small and least, in the inks of drawings/furniture.ts. `p` and `q` are
 * a piece's own color, bright and in the shade; what is a space is seen through.
 */
import type { Stamp } from '../drawings/furniture';
import { pictures } from '../drawings/upright';

const STANDS = {
  // The band round a roof on columns: a painted board, or the steel that carries it.
  fascia: ['p', '', '====\n----', '====', '='],
  truss: ['m', '', '-----\n\\ / \\\n-----', '\\/\\/', 'x'],
  // A covered court: its floor, its lanes, a board with the square over the ring, and the benches.
  floor: ['p', ',q', '::::,:::\n:,::::::\n::::::,:', ':::,\n:,::', ':'],
  lane: ['p', '', '=====\n=====', '==', '='],
  board: ['s', ':k#r', '.----.\n|.##.|\n|.##.|\n+----+', '+--+\n|##|\n+--+', '[#]'],
  // The ring, as a stamp: from above it is what one sees of the basket.
  ring: ['p', '', ".-.\n( )\n'-'", '()', 'o'],
  bench: ['w', '', '======', '====', '='],
  // A lamp under the roof.
  lamp: ['L', '', '(o)', 'o', 'o'],
  // A gas station: a pump from its front and its back, and the curb it stands on.
  pump: ['p', '8y[k]k:k', '+--+\n|88|\n|::|\n|[]|\n+--+', '+--+\n|88|\n+--+', '88'],
  curb: ['s', '/y', '==/=/=', '=/=', '='],
  // Hollow blocks, three rows to a meter, in bays between columns; and with vines on them.
  blocks: [
    'p',
    '_q|qHs',
    'H-+--+--+-\nH_|__|__|_\nH-+--+--+-\nH_|__|__|_',
    'H-+--+\nH_|__|',
    'H#=#',
  ],
  'blocks~': [
    'p',
    '_q|qHs%g&g*g',
    'H-+%%+--+-\nH%&|%*|__|_\nH%%%&%+-%-\nH&%%%%*%&_',
    'H%&--+\nH%%&%|',
    'H%=&',
  ],
  // Steel bars, wire on posts, a hedge from its side and its top, and a gate.
  bars: ['p', 'Hs', 'H^^^^^\nH|||||\nH-----\nH|||||', 'H||||\nH||||', 'H|||'],
  wire: ['k', 'Hm', 'H\\/\\/\\\nH/\\/\\/\nH\\/\\/\\\nH/\\/\\/', 'Hxxx\nHxxx', 'H::'],
  'wire~': ['k', 'Hm%g&g', 'H\\/%/\\\nH%\\&/\\\nH%&%%/\nH&%%&%', 'Hx%x\nH%&%', 'H%:'],
  hedge: ['g', '', '%&%%&%\n&%%&%%\n%%&%%&', '%&%&\n&%%%', '%&'],
  gate: ['p', '-q', '+-^^-+\n||||||\n|----|\n||||||\n+-||-+', '+--+\n||||\n+--+', '||'],
  // Iron sheets round a building site.
  sheets: ['p', 'Hk', '||||||\n||||||\nH|||||', '|||\nH||', '||'],
  // A building site: a floor's concrete, boards, walls of blocks, and scaffolding.
  slab: ['p', '.q', ':::.::::\n::::::.:\n.:::::::', '::.:\n.:::', ':'],
  boards: ['w', '', '====\n----', '==\n--', '='],
  infill: ['m', '_k|k', '-+--+-\n_|__|_', '+-+-\n_|_|', '#'],
  scaffold: ['y', '=w', '|\\  /|\n| \\/ |\n|====|', '|\\/|\n|==|', '|='],
  walls: ['p', '[k]k+c_q', '::::::\n:[++]:\n:[++]:\n______', ':::::\n:[+]:\n_____', '[+]'],
  tiles: ['p', '', '======\n------', '====\n----', '='],
} satisfies Record<string, Stamp>;

export type StandPicture = keyof typeof STANDS;
export const STAND_PICTURES = pictures<StandPicture>(STANDS);
