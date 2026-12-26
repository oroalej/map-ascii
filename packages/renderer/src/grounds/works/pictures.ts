/** What stands at a factory or along a farm's barns, as pictures (drawings/upright.ts): each large, small and least. */
import type { Stamp } from '../../drawings/furniture';
import { pictures } from '../../drawings/upright';

const FAN = [
  ['p', '(k)k', '(+)', '(+)', '(+)', '+'],
  ['p', '(k)k', '(x)', '(x)', '(x)', 'x'],
] as const satisfies readonly Stamp[];
const BELT = [
  ['p', '', 'o', 'o', 'o'],
  ['p', '', '=', '=', '='],
  ['p', '', '=', '=', '='],
] as const satisfies readonly Stamp[];
const THINGS = {
  // From above, the blades of a fan in their ring, and the open mouth of a stack.
  fan: FAN[0],
  mouth: ['s', '', '(O)', '(O)', '(O)'],
  // A silo's lid, the hatch on that, and its sheets from the side.
  cone: ['p', '', " .-. \n( o )\n '-' ", 'O', 'O'],
  hatch: ['p', '', '(o)', 'o', 'o'],
  steel: ['p', '', '||||\n||||', '||', '|'],
  // Crates in stacks: from above their bottles, from the side their slats.
  crates: ['p', '', '[##]\n[##]', '[#]', '#'],
  slats: ['p', '', '====\n====', '==', '='],
  // A bin of steel, open on top, and what runs along a belt: a lump, and the bare belt behind it.
  casing: ['p', '', '[][]\n[][]', '[]', '#'],
  grid: ['p', '', '####\n####', '##', '#'],
  lump: BELT[0],
  // The sides of a heap, by the way that they run down on the screen.
  level: ['p', '', '-=:-\n=--:\n-:=-', '-:=', '='],
  falls: ['p', '', '\\\\:\\\n:\\\\\\\n\\\\\\:', '\\:\\', '\\'],
  steep: ['p', '', '||:|\n:|||\n||:|', '|:|', '|'],
  climbs: ['p', '', '//:/\n:///\n///:', '/:/', '/'],
} satisfies Record<string, Stamp>;

export type WorksPicture = keyof typeof THINGS;
export const WORKS_PICTURES = pictures<WorksPicture>(THINGS, { fan: FAN, lump: BELT });
