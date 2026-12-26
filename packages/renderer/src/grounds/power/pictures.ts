/**
 * What stands in a power station's yard, as pictures for its flat pieces (drawings/upright.ts): each
 * large, small and least, in the inks of drawings/furniture.ts.
 */
import type { Stamp } from '../../drawings/furniture';
import { pictures } from '../../drawings/upright';

const STEEL = {
  // The beam of a frame, and where it sits on its post.
  beam: ['p', '', '=====\n\\/\\/\\\n-----', '\\/\\/', 'x'],
  head: ['s', '', '#', '#', '+'],
  // The strings of insulators that a wire hangs on.
  string: ['p', '', '8', '8', 'o'],
  // A transformer: its fins from the side, its lid with the three bushings, and the oil tank over it.
  fins: ['p', '_q-q', '-------\n|||||||\n|||||||\n_______', '-----\n|||||', '|||'],
  lid: ['p', 'os(q)q', '[=====]\n[(o)oo]\n[=====]', '[===]\n[ooo]', '[o]'],
  // Capacitors in their racks, from the side and from above.
  racks: ['p', '=q', '#=#=#=\n#=#=#=\n#=#=#=\n| | | ', '#=#=\n#=#=', '#='],
  cans: ['p', '=q', '#=#=#=', '#=#=', '#='],
  // A pylon and its arms, where a character is as wide as it is.
  pylon: ['p', '', '#', 'X', 'x'],
} satisfies Record<string, Stamp>;

export type SteelPicture = keyof typeof STEEL;
export const STEEL_PICTURES = pictures<SteelPicture>(STEEL);
