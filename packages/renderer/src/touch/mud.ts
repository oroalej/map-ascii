/**
 * A click on a river's bed at low water: the mud gives with a squelch, and water seeps into the dent
 * it leaves.
 */
import { faded } from './ink';
import type { React } from './touches';

/** The specks that fly off and stay where they fall, characters from the click. */
const SPECKS = [[-3, 0], [-1.6, -1], [2.4, -1], [3.2, 0], [1, 1], [-2.2, 1]] as const; // prettier-ignore
const SPLAT_S = 0.25;
/** When water starts to seep in, when it is full, and when all of it is over, s. */
const DENT = { seeps: 0.6, full: 1.1, over: 2.6 } as const;
const COLOR = { mud: 0xd9bd97, water: 0x7fb4d6 } as const;

export const squelch: React = ({ at }) => ({
  touches: [
    {
      at,
      seconds: DENT.over,
      layer: 'ground',
      draw({ age, mark }) {
        const out = Math.min(1, age / SPLAT_S),
          dim = Math.floor((3 * Math.max(0, age - DENT.full)) / (DENT.over - DENT.full));
        for (const [across, down] of SPECKS)
          mark(out < 1 ? '.' : ',', across * out, down * out, faded(COLOR.mud, dim));
        mark('(', -1, 0, faded(COLOR.mud, dim));
        mark(')', 1, 0, faded(COLOR.mud, dim));
        const water = age >= DENT.seeps;
        mark(age >= DENT.full ? '~' : water ? '-' : '.', 0, 0, faded(water ? COLOR.water : COLOR.mud, dim)); // prettier-ignore
      },
    },
  ],
  reply: { kind: 'bed' },
});
