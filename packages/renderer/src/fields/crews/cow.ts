/**
 * One of the cattle, whether a farm has it (cattle.ts) or it goes about on a plain (grounds/open/herd.ts):
 * its hide, what it does with its head, and what it answers to a click.
 */
import { sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { CATTLE, Cow } from '../figures/cattle';

export const COW = {
  /** How long it eats to one side, s; how often it looks up instead; and how long after a click. */
  bite: 3.4,
  looks: 0.12,
  minds: 5,
  /** Up to how much ground to a character they show, m. */
  far: 5,
} as const;
/** Brown, red, cream, black and gray ones, and what their patches and muzzles are. */
const HIDES = [
  [0xb8723c, 0xf0dcc0],
  [0xd9b98c, 0x8a5a34],
  [0x9c4f2c, 0xe8c8a0],
  [0xefe6d4, 0x4a3a30],
  [0xc9c2b6, 0x6f675e],
  [0x7a4a30, 0xf4ead8],
] as const;
const Dice = { hide: 602, looks: 604, at: 605 } as const;

/** What it is drawn as at a place: `out` on the grass, or lying down for the night or a storm. */
export function cowOn(
  place: Pick<VisibleAgent, 'lng' | 'lat' | 'ahead' | 'side'>,
  { id, clock, out, moves, looks }: { id: number; clock: number; out: boolean; moves: boolean; looks: boolean }, // prettier-ignore
): VisibleAgent {
  const bite = Math.floor(clock / COW.bite + sample(id, 3, Dice.at));
  const grazes = looks || sample(id, bite, Dice.looks) < COW.looks ? Cow.looks : bite & 1 ? Cow.left : Cow.right; // prettier-ignore
  const hide = HIDES[Math.floor(sample(id, 0, Dice.hide) * HIDES.length)]!;
  return {
    kind: 'person',
    // Its voice is that of a carabao.
    vehicle: 'carabao',
    ...place,
    flap: moves ? Math.floor(clock * 2) & 1 : 0,
    drawSeed: id,
    stays: true,
    fieldLabel: out ? 'Cattle grazing (simulated)' : 'Cattle resting (simulated)',
    drawn: [{ figure: CATTLE.cow, step: out ? grazes : Cow.lies, colors: hide, tall: 1.2 }],
  };
}

/** The same with its answer to a click `at` that moment. */
export const answered = (cow: VisibleAgent, at: number, minutes: number): VisibleAgent => ({
  ...cow,
  emoji: {
    id: `cow/${cow.drawSeed}/${at}`,
    subject: 'person',
    mood: minutes < 5 * 60 || minutes >= 19 * 60 ? 'sleepy' : 'yummy',
    wordless: true,
    poke: true,
  },
});
