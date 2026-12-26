/** The ground of hot springs (`Grounds.springs`), as it is drawn: their pools, and all that is laid out round those. */
import type { Drawing } from '../../drawings/frame';
import type { Ground } from '../../fields/land';
import { SPRINGS_LOOK, springsFragment, springsVertex } from '../../shaders/grounds/springs';
import { drawSheets, type Laid, type Painted } from '../drawing';
import { around, Sheet } from '../sheet';
import type { Bath } from './plan';

/** How much ground a texel is, m; and half as wide as a path and a bridge are. */
const GRAIN = 0.25;
const HALF = { path: 0.95, bridge: 1 } as const;
const SPRINGS: Laid = {
  name: 'ink-springs',
  vertex: springsVertex,
  fragment: springsFragment,
  far: SPRINGS_LOOK.far,
};

export class Pools {
  private readonly sheets: readonly Painted[];
  constructor(
    baths: readonly Bath[],
    private readonly ground: Ground,
  ) {
    this.sheets = baths.flatMap(sheetsOf);
  }

  draw: Drawing = (...given) => {
    const { rain = 0, wet = 0 } = given[3].weather;
    if (this.sheets.length)
      drawSheets({ ...SPRINGS, uniforms: { u_falling: rain, u_damp: wet } }, this.ground, this.sheets, ...given); // prettier-ignore
  };
}

function sheetsOf({ pools, laid, spots }: Bath): Painted[] {
  const [decks, paths, bridges] = [laid.decks, laid.paths, laid.bridges].map((all) => all.map(spots)) as [ReturnType<typeof spots>[], ReturnType<typeof spots>[], ReturnType<typeof spots>[]]; // prettier-ignore
  const box = around([...decks, ...paths, ...bridges].flat(), 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN * 2);
    for (const ring of decks) sheet.ring(0, ring);
    for (const { ring } of pools) sheet.ring(1, ring);
    for (const path of paths) sheet.line(2, path, HALF.path);
    for (const bridge of bridges) sheet.line(3, bridge, HALF.bridge);
    return sheet;
  };
  return [
    { box, paint, uniforms: { u_pool: [0, 0, 0, 0], u_steps: [0, 0, 0, 0] } },
    ...pools.map(({ ring, heat, deep, steps, enters }, i) => {
      const box = around(ring, 1);
      const paint = () => {
        const sheet = new Sheet(box, GRAIN);
        sheet.ring(1, ring);
        return sheet;
      };
      return { box, paint, uniforms: { u_pool: [heat, deep, ((i + 1) * 0.618) % 1, 1], u_steps: [...steps, ...enters] } }; // prettier-ignore
    }),
  ];
}
