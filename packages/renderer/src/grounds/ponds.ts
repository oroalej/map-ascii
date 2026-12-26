/** The ponds that were dug (`Grounds.ponds`): the banks of earth round them, as they are drawn. */
import { DIKE, type Pond } from '@atlas/shared';
import type { Drawing } from '../drawings/frame';
import type { Ground, Spot } from '../fields/land';
import { BANK_LOOK, banksFragment, banksVertex } from '../shaders/grounds/banks';
import { drawSheets, type Laid, type Painted } from './drawing';
import { around, Sheet } from './sheet';

/** How much ground a texel is, m; and ponds that are no farther apart share a sheet, m. */
const GRAIN = 0.6;
const APART = 60;

const BANKS: Laid = {
  name: 'ink-banks',
  vertex: banksVertex,
  fragment: banksFragment,
  far: BANK_LOOK.far,
};

/** Rings in groups, each with whatever lies near one of its others. */
export function grouped(rings: readonly (readonly Spot[])[]): (readonly Spot[])[][] {
  const groups: { box: ReturnType<typeof around>; rings: (readonly Spot[])[] }[] = [];
  for (const ring of rings) {
    let box = around(ring, APART / 2);
    const all = [ring];
    for (let i = groups.length - 1; i >= 0; i--) {
      const other = groups[i]!;
      const { box: b } = other;
      if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue;
      box = [Math.min(b[0], box[0]), Math.min(b[1], box[1]), Math.max(b[2], box[2]), Math.max(b[3], box[3])]; // prettier-ignore
      all.push(...other.rings);
      groups.splice(i, 1);
    }
    groups.push({ box, rings: all });
  }
  return groups.map(({ rings }) => rings);
}

export class Banks {
  private readonly sheets: readonly Painted[];
  constructor(
    ponds: readonly Pond[],
    private readonly ground: Ground,
  ) {
    const rings = ponds.map(({ ring }) => ring.map((at) => ground.meters(at)));
    this.sheets = grouped(rings).map((all) => {
      const box = around(all.flat(), 2 * DIKE);
      const paint = () => {
        const sheet = new Sheet(box, GRAIN);
        for (const ring of all) sheet.ring(0, ring);
        return sheet;
      };
      return { box, paint };
    });
  }

  draw: Drawing = (...given) => {
    drawSheets(BANKS, this.ground, this.sheets, ...given);
  };
}
