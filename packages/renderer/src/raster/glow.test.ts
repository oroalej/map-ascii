import { describe, expect, it } from 'vitest';
import { GLOW_STRIDE, GlowBuilder, glowCells, Lit, litBy } from './glow';
import { EXTENT } from './tile-space';

describe('whose hours a building keeps', () => {
  it('goes by its class, its kind, its shop front and its size', () => {
    const lit = (className: string, kind = '', front = false, area = 100) =>
      litBy(className, kind, front, area)?.[0];
    expect(lit('building')).toBe(Lit.home);
    expect(lit('building', 'building=house', false, 2000)).toBe(Lit.home);
    expect(lit('building', '', true)).toBe(Lit.shop);
    expect(lit('building', 'amenity=restaurant')).toBe(Lit.shop);
    expect(lit('building', '', false, 2000)).toBe(Lit.market);
    expect(lit('building_market')).toBe(Lit.market);
    expect(lit('building_school')).toBe(Lit.day);
    expect(lit('building_religious')).toBe(Lit.day);
    expect(lit('building', 'building=office', true)).toBe(Lit.day);
    expect(lit('building_hospital')).toBe(Lit.always);
    expect(lit('building', 'amenity=fuel', true)).toBe(Lit.always);
    expect(lit('building_ruin')).toBeUndefined();
  });

  it('gives a mall more light than a warehouse as large', () => {
    const light = (front: boolean) => litBy('building', '', front, 5000)![1];
    expect(light(true)).toBeGreaterThan(light(false));
  });
});

describe('the light in a tile', () => {
  const Z = 16;
  const CELL = EXTENT / glowCells(Z);
  /** A cell is 32 m wide. */
  const builder = (z = Z) => new GlowBuilder(z, 32 / CELL / 2 ** (z - Z));
  const middle = (column: number, row: number, cell = CELL) => ({
    x: (column + 0.5) * cell,
    y: (row + 0.5) * cell,
  });
  /** Column, row, whose hours, how much and its seed, of each. */
  const records = (made: GlowBuilder) => {
    const all = made.finish() ?? [];
    return Array.from({ length: all.length / GLOW_STRIDE }, (_, i) =>
      [...all.slice(i * GLOW_STRIDE, (i + 1) * GLOW_STRIDE)].map((n) => +n.toFixed(3)),
    );
  };

  it('is what stands in each cell: the shops one by one, the rest as one', () => {
    const made = builder();
    made.place([Lit.home, 0.6], middle(2, 3), 512, 1);
    made.place([Lit.home, 0.6], middle(2, 3), 256, 2);
    made.place([Lit.shop, 1], middle(2, 3), 60, 77);
    made.place([Lit.shop, 1], middle(2, 3), 2048, 78);
    // A fuel station of which only a point is mapped.
    made.place([Lit.always, 1.2], middle(5, 0), 0, 3);
    // Another tile's, whose own has it.
    made.place([Lit.home, 0.6], { x: -1, y: 5 }, 512, 4);
    expect(records(made)).toEqual([
      [2, 3, Lit.shop, 0.9, 77],
      [2, 3, Lit.shop, 2, 78],
      [2, 3, Lit.home, 0.45, 0],
      [5, 0, Lit.always, 1.44, 0],
    ]);
  });

  it('is in every cell that a large roof covers, also where its middle is in the next tile', () => {
    const made = builder();
    const [x0, x1, y1] = [14 * CELL, 19 * CELL, 2 * CELL];
    const roof = [[{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]]; // prettier-ignore
    made.place([Lit.market, 1.3], { x: (x0 + x1) / 2, y: CELL }, 10 * 32 ** 2, 1, roof);
    expect(records(made)).toEqual(
      [[14, 0], [15, 0], [14, 1], [15, 1]].map((cell) => [...cell, Lit.market, 1.3, 0]), // prettier-ignore
    );
  });

  it('goes along the streets by how much of one is in a cell', () => {
    const made = builder();
    made.street([middle(0, 4), middle(2, 4)], Lit.major);
    const all = records(made);
    expect(all.map(([column]) => column)).toEqual([0, 1, 2]);
    expect(all[1]![3]).toBeCloseTo(2 * all[0]![3]!, 5);
    expect(all[1]![3]).toBeCloseTo(all[0]![3]! + all[2]![3]!, 5);
  });

  it('is the same in a coarser tile, and in none too coarse for buildings', () => {
    const lights = (z: number) => {
      const made = builder(z);
      made.place([Lit.home, 0.6], middle(2, 3, EXTENT / glowCells(z)), 512, 1);
      return records(made);
    };
    expect(lights(15)).toEqual(lights(16));
    expect(lights(13)).toEqual([]);
    expect(builder().finish()).toBeUndefined();
  });
});
