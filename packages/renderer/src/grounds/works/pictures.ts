/** What stands at a factory or along a farm's barns, as pictures (drawings/upright.ts): each large, small and least. */
import type { Stamp } from '../../drawings/furniture';
import { pictures } from '../../drawings/upright';

const FAN = [
  ['p', '(k)k', '(+)', '(+)', '(+)', '+'],
  ['p', '(k)k', '(x)', '(x)', '(x)', 'x'],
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
} satisfies Record<string, Stamp>;

export type WorksPicture = keyof typeof THINGS;
export const WORKS_PICTURES = pictures<WorksPicture>(THINGS, { fan: FAN });
