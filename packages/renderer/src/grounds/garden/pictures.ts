/** What stands in a garden, as pictures for its flat pieces and stamps (drawings/upright.ts). */
import type { Stamp } from '../../drawings/furniture';
import { pictures } from '../../drawings/upright';

const GARDEN = {
  // A hedge from its side and from above, clipped.
  hedge: ['g', '', '%&%@&%\n&%8%%&\n%%&%@%', '%&%&\n&%%%', '%&'],
  // A bush clipped into a ball, on its short trunk.
  ball: ['g', '', ".@@.\n@&%@\n`@@'", '(@)', '@'],
  // The chute of a slide between its rails, and the ladder up to it.
  chute: ['p', '', '======\n      \n======', '===', '='],
  rungs: ['p', '', 'H\nH\nH', 'H', 'H'],
  deck: ['p', '', '###\n###', '#', '#'],
} satisfies Record<string, Stamp>;

export type GardenPicture = keyof typeof GARDEN;
export const GARDEN_PICTURES = pictures<GardenPicture>(GARDEN);
