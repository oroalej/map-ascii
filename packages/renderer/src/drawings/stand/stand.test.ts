import { describe, expect, it } from 'vitest';
import { SIZES } from '../../characters';
import { type CraftType, VEHICLES } from '../../life/vehicles';
import { LETTERS } from '../../shaders/ascii';
import { artStamp, craftStamp, type FigureName, Role, type Stamp, toLetters } from '../stamps';
import { ARTS } from '../stamps';
import { hasBody, standBody } from './bodies';
import type { Lean, Raised } from './board';
import { standCraft, standsUp } from './crafts';
import { WORN } from '../movers/wear';
import { standPerson } from './people';

const LEANS: readonly Lean[] = [[0, 0], [9, 0], [-6, 0], [0, 5], [0, -7], [8, -4], [-3, 1], [1, 0]]; // prettier-ignore

/** Its rows of text, and the same with a role for each character. */
const textOf = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => LETTERS[cells[(row * cols + col) * 2]!]).join(''),
  );
const rolesOf = ({ cells }: Stamp) => new Set(cells.filter((_, i) => i & 1));

/** There is something of it, all in characters that the map has. */
const isWhole = (raised: Raised) => {
  expect(raised.cells).toHaveLength(raised.cols * raised.rows * 2);
  expect(raised.highs).toHaveLength(raised.cols * raised.rows);
  expect(textOf(raised).join('')).not.toContain('undefined');
  expect(rolesOf(raised).size).toBeGreaterThan(1);
};

const flatCraft = (craft: CraftType, angle: number, wide: number) => {
  const flat = craftStamp(craft, 0, angle, [wide, wide * 1.65]);
  toLetters(flat.cells);
  return flat;
};

describe('standCraft', () => {
  it('stands every craft up, whichever way it heads and leans', () => {
    for (const craft of Object.keys(VEHICLES) as CraftType[]) {
      if (!standsUp(craft)) continue;
      for (const wide of [0.3, ...SIZES.slice(0, 3)])
        for (let way = 0; way < 8; way++) {
          const angle = (way * Math.PI) / 4,
            flat = flatCraft(craft, angle, wide);
          for (const lean of LEANS)
            isWhole(
              standCraft(flat, { craft, look: way, angle, cell: [wide, wide * 1.65], lean, reach: [0, VEHICLES[craft].height] }), // prettier-ignore
            );
        }
    }
  });
  it('shows windows, passengers and wheels under the roof of a bus', () => {
    const flat = flatCraft('bus', 0, 0.34);
    const up = standCraft(flat, { craft: 'bus', look: 0, angle: 0, cell: [0.34, 0.56], lean: [0, -8], reach: [0, 3.2] }); // prettier-ignore
    const rows = textOf(up).map((row) => row.trim());
    // The roof is as it is drawn from above, at the top.
    const roof = textOf(flat).map((row) => row.trim());
    expect(rows.slice(1, 5)).toEqual(roof.filter(Boolean));
    expect(rows.at(-2)).toMatch(/^:*O+:+O+:*$/);
    expect(rolesOf(up)).toContain(Role.skin);
    expect(up.rows).toBe(roof.filter(Boolean).length + 8 + 2);
  });
  it('shows its lamps on the end that faces the middle', () => {
    const lit = (lean: Lean) => {
      const flat = flatCraft('car', 0, 0.34);
      const { cells, highs } = standCraft(flat, { craft: 'car', look: 0, angle: 0, cell: [0.34, 0.56], lean, reach: [0, 1.5], lamps: { brake: true } }); // prettier-ignore
      return highs.filter((high, at) => high > 0 && cells[at * 2 + 1] === Role.brake).length;
    };
    // Seen from behind, and from ahead.
    expect(lit([8, 0])).toBeGreaterThan(0);
    expect(lit([-8, 0])).toBe(0);
  });
});

const flatFigure = (name: FigureName, facing = 0) => {
  const flat = artStamp(ARTS[name].find((arts) => arts.length)![facing]!);
  toLetters(flat.cells);
  return flat;
};

describe('standPerson', () => {
  const look = { name: 'adult', size: 0, step: 2, worn: 0, way: 2, cell: [0.3, 0.5] } as const;
  it('shows a face to the middle of the screen, and hair from behind', () => {
    const flat = flatFigure('adult');
    const faces = (way: number) =>
      rolesOf(standPerson(flat, { ...look, way }, [0, -6], [0, 1.6])).has(Role.skin);
    // Down the screen is toward the middle there.
    expect(faces(2)).toBe(true);
    expect(textOf(standPerson(flat, look, [0, -4], [0, 1.6])).map((row) => row.trim())).toEqual(
      ['', '(@)', '/###\\', "'###'", '| |', '| |', ''], // prettier-ignore
    );
    const behind = standPerson(flat, { ...look, way: 6, size: 1 }, [0, -4], [0, 1.6]);
    expect(rolesOf(behind)).not.toContain(Role.skin);
  });
  it('is seen from above wherever their head is not up the screen, with their body behind them', () => {
    const above = flatFigure('adult');
    const shown = textOf(above).filter((row) => row.trim());
    for (const lean of [
      [0, 4],
      [6, 0],
      [-6, -2],
      [3, 3],
    ] as const) {
      // prettier-ignore
      const up = standPerson(above, look, lean, [0, 1.6]);
      // Only one head, and it is where their head is.
      expect(rolesOf(up)).not.toContain(Role.skin);
      expect(textOf(up).join('').split('@')).toHaveLength(2);
      const head = up.cells.findIndex((code, i) => !(i & 1) && LETTERS[code] === '@') / 2;
      const flat = above.cells.findIndex((code, i) => !(i & 1) && LETTERS[code] === '@') / 2;
      expect([(head % up.cols) + up.from[0], Math.floor(head / up.cols) + up.from[1]]).toEqual([
        (flat % above.cols) + lean[0],
        Math.floor(flat / above.cols) + lean[1],
      ]);
      expect(rolesOf(up)).toContain(Role.under);
    }
    // At the bottom of the screen they look as they do without a tilt.
    const down = textOf(standPerson(above, look, [0, 4], [0, 1.6])).filter((row) => row.trim());
    expect(down.slice(-shown.length + 1).map((row) => row.trim())).toEqual(
      shown.slice(1).map((row) => row.trim()),
    );
  });
  it('has a sack on a shoulder in every size', () => {
    for (const size of [0, 1, 2])
      expect(textOf(standPerson(flatFigure('adult'), { ...look, size, worn: WORN.sack }, [0, -6], [0, 1.6])).join('')).toContain('&'); // prettier-ignore
  });
  it('stands everybody up', () => {
    for (const name of [
      'adult',
      'child',
      'idle',
      'child-idle',
      'haul',
      'wave',
      'wave-one',
      'seated',
      'umbrella',
      'fisher',
      'rower',
    ] as const)
      // prettier-ignore
      for (const lean of LEANS)
        for (let way = -1; way < 9; way++) {
          const flat = flatFigure(name);
          isWhole(standPerson(flat, { ...look, name, way, worn: 0xffff }, lean, [0.3, 1.9]));
        }
  });
});

describe('standBody', () => {
  it('stands animals, riders and carts up', () => {
    for (const name of Object.keys(ARTS) as FigureName[]) {
      if (!hasBody(name)) continue;
      for (const lean of LEANS)
        for (const angle of [0, 2, 4])
          isWhole(standBody(flatFigure(name), name, angle, [0.3, 0.5], lean, [0, 1.4]));
    }
  });
  it('has a stall under an awning on posts, and what it sells lower down', () => {
    const flat = flatFigure('cart');
    const seen = (lean: Lean) => textOf(standBody(flat, 'cart', 0, [0.3, 0.5], lean, [0, 2.2]));
    const rows = (lean: Lean) => seen(lean).map((row) => row.trim()).filter(Boolean); // prettier-ignore
    const [roof, goods] = [
      ['.-------.', '|#=#=#=#|', "'v^v^v^v'"],
      ['{oO&88%%}', '{O8o8%&%*'],
    ];
    // From in front one looks in between its posts, down to the goods.
    expect(rows([0, -5])).toEqual([...roof, 'vvvvvvvvv', '|       |', '|       |', ...goods, '=========', '|       |']); // prettier-ignore
    // From behind its awning is over them.
    expect(rows([0, 4])).toEqual(['|=======|', '|       |', ...roof]);
  });
  it('has a carabao on its legs, with its horns at the top', () => {
    const up = standBody(flatFigure('carabao'), 'carabao', 0, [0.3, 0.5], [0, -5], [0, 1.4]);
    const highs = (role: Role) =>
      [...up.highs].filter((_, at) => up.cells[at * 2 + 1] === role).sort((a, b) => b - a);
    expect(highs(Role.pale)[0]).toBeGreaterThanOrEqual(highs(Role.paint)[0]!);
    expect(textOf(up).at(-3)).toMatch(/\|/);
  });
});
