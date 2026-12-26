/** A forest that was planted on a dump (`Grounds.forests`), as its ground is drawn; its trees are in the tiles (planted.ts). */
import type { YoungForest } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { drawUprights, pictures, tileAround, Uprights } from '../../drawings/upright';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { FOREST_LOOK, forestFragment, forestVertex } from '../../shaders/grounds/forest';
import { lightWay } from '../../sunlight';
import { drawSheets, viewOf, type Laid, type Painted } from '../drawing';
import { around, Sheet } from '../sheet';
import { PLANTED, plantedBy, plantedTrees, rowsOf } from './planted';

const GRAIN = 1;
const PATH = 1.3;
/** The soil that was put over it lies bare for so many years after it was closed: how much of it in each. */
const BARE = [1, 0.9, 0.45] as const;
const FOREST: Laid = {
  name: 'ink-forest',
  vertex: forestVertex,
  fragment: forestFragment,
  far: FOREST_LOOK.far,
};

/** From the gate to the middle of the mound, and on along its middle row to both sides. */
export function footpath(forest: YoungForest, meters: (at: readonly [number, number]) => Spot): Spot[] {
  const { back, box, on } = rowsOf(forest);
  const middle = (box[1] + box[3]) / 2;
  const [u] = on(forest.gate);
  const [far, near] = [box[0] + 0.3 * (box[2] - box[0]), box[0] + 0.62 * (box[2] - box[0])];
  return [forest.gate, back([Math.min(u, near), middle]), back([far, middle])].map((at) => meters(at));
} // prettier-ignore

/** Trees that are too small yet for a crown, from above and from the side. */
const SAPLINGS = pictures({
  sprig: ['p', '=w', '\\|/\n-=-', 'Y', 'y'],
  shoot: ['p', '=w', 'v\n=', 'v', ','],
  bushy: ['p', '=w', '\\*/\n*%*\n =', '*Y*', 'Y'],
});
const GREENS = [0x8ce05a, 0x6fd060, 0xa8dc58, 0x5cc474] as const;
/** Where the map leans, their tops are seen so far out of their place at most, m. */
const LEANS = 4;

export class Mounds {
  private readonly sheets: readonly Painted[];
  private list: Uprights<'sprig' | 'shoot' | 'bushy'> | undefined;
  private readonly box: Box;
  constructor(
    private readonly forests: readonly YoungForest[],
    private readonly ground: Ground,
  ) {
    this.sheets = forests.map((forest) => moundOf(forest, ground));
    this.box = around(forests.flatMap(({ ring }) => ring.map((at) => ground.meters(at))), LEANS); // prettier-ignore
  }

  /** The saplings on it. */
  stand: Drawing = (gl, programs, targets, frame) => {
    if (!this.forests.length || frame.metersPerPx * frame.box[0] > FOREST_LOOK.saplings) return;
    if (!meet(this.box, viewOf(this.ground, frame))) return;
    this.list ??= this.raise();
    drawUprights(this.list, !!frame.shown, gl, programs, targets, frame);
  };
  private raise() {
    const list = new Uprights(SAPLINGS);
    const [lng, lat] = this.forests[0]!.ring[0]!;
    list.begin(tileAround({ lng, lat }));
    for (const forest of this.forests)
      for (const [i, { at, high, crown }] of plantedTrees(forest, forest.seen).entries())
        if (crown <= PLANTED.sapling)
          list.stamp(list.at(at, high / 2), high < 1.4 ? 'shoot' : high < 2.4 ? 'sprig' : 'bushy', { ink: GREENS[i % GREENS.length]!, on: -1 }); // prettier-ignore
    list.sort();
    return list;
  }

  draw: Drawing = (...given) => {
    if (!this.sheets.length) return;
    const uniforms = {
      u_wet: given[3].weather.wet ?? 0,
      u_day: given[3].daylight,
      u_toward: lightWay(given[3]),
    };
    drawSheets({ ...FOREST, uniforms }, this.ground, this.sheets, ...given);
  };
}

function moundOf(forest: YoungForest, ground: Ground): Painted {
  const meters = (at: readonly [number, number]) => ground.meters(at);
  const ring = forest.ring.map(meters);
  const box = around(ring, 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, ring);
    if (forest.seen >= forest.dump) sheet.line(1, footpath(forest, meters), PATH);
    return sheet;
  };
  // From the middle of the first row on, straight across all of them.
  const { back, box: rows } = rowsOf(forest);
  const across = (v: number) => meters(back([(rows[0] + rows[2]) / 2, v]));
  const [first, last] = [across(rows[3]), across(rows[1])];
  const deep = rows[3] - rows[1];
  const { planted, seen, dump } = forest;
  // All that was not planted at once is poor; what was not planted yet lies bare.
  const good = planted.length > 1 ? planted[0]![1] * deep : 2 * deep;
  const bare = seen < dump ? 0 : (BARE[seen - dump] ?? 0);
  const from = seen < (plantedBy(forest, 0) ?? seen) ? plus(first, unit(less(first, last)), 2 * deep) : first; // prettier-ignore
  return {
    box,
    paint,
    uniforms: { u_rows: [...from, ...unit(less(last, first))], u_poor: [good, bare, seen < dump ? 1 : 0] }, // prettier-ignore
  };
}
