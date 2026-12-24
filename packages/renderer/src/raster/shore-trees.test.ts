import { expect, it } from 'vitest';
import { quietPlaces, shoreTrees, SHORE_M, SHORE_STRIDE, type Shore } from './shore-trees';
import type { TilePoint } from './tile-space';
import type { TreeRecord } from './tree-records';

/** Half a meter a unit. */
const UNIT = 0.5;
/** How far a bush on a bank reaches, m. */
const BUSH = 3.5;
const tree = (x: number, y: number, radius = 8): TreeRecord => [x, y, radius, 8, 1, 0];
const down = (x: number): TilePoint[] => [
  { x, y: -100 },
  { x, y: 5000 },
];
const found = (
  trees: TreeRecord[],
  shores: Shore[],
  woods: TilePoint[][][] = [],
  quiet = (_: TilePoint) => true,
): { x: number; y: number; radius: number; water: number[] }[] => {
  const packed = [...(shoreTrees(trees, woods, shores, quiet, UNIT, 4096) ?? [])];
  return Array.from({ length: packed.length / SHORE_STRIDE }, (_, i) => {
    const [x, y, radius, ...water] = packed.slice(i * SHORE_STRIDE, (i + 1) * SHORE_STRIDE);
    return { x: x!, y: y!, radius: radius!, water };
  });
};
/** The same without the bushes along the banks. */
const trunks = (...of: Parameters<typeof found>) =>
  found(...of).filter(({ radius }) => radius !== BUSH);

it('keeps the crowns whose rim is by the water, and says which way it is', () => {
  const [near, far] = [tree(1058, 2000), tree(1060, 2000)];
  // A crown of 4 m, whose trunk is 29 m from the water, and one of 30 m.
  expect(trunks([near, far], [{ line: down(1000), half: 0 }])).toEqual([
    { x: 1058, y: 2000, radius: 4, water: [-SHORE_M - 4, 0] },
  ]);
  // The widest a crown gets, 30 m to its rim.
  expect(trunks([tree(1108, 2000, 60)], [{ line: down(1000), half: 0 }])).toHaveLength(1);
  // The same tree is nearer to a stream that is wider.
  expect(trunks([near], [{ line: down(1000), half: 6 }])[0]!.water).toEqual([-23, 0]);
  expect(trunks([tree(1040, 2000)], [{ line: down(1000), half: 0 }])[0]!.water).toEqual([-20, 0]);
});

it('goes by the nearest of several, and has nothing where there is no water', () => {
  const shores = [down(1000), down(1080)].map((line) => ({ line, half: 0 }));
  expect(trunks([tree(1050, 700)], shores)[0]!.water).toEqual([15, 0]);
  expect(shoreTrees([tree(10, 10)], [], [], () => true, UNIT, 4096)).toBeUndefined();
  expect(trunks([tree(3000, 10)], shores)).toEqual([]);
});

it('leaves the trees in its margin to the tile that has them', () => {
  const shores = [{ line: down(0), half: 0 }];
  expect(trunks([tree(-4, 50), tree(4, 50), tree(4, 4096)], shores).map(({ x }) => x)).toEqual([4]);
});

it('takes places along the edge of a wood by the water, a little way in', () => {
  const wood = [
    [1020, 500],
    [1020, 900],
    [1400, 900],
    [1400, 500],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  for (const ring of [wood, [...wood].reverse()]) {
    const places = trunks([], [{ line: down(1000), half: 0 }], [[[...ring, ring[0]!]]]);
    const bank = places.filter(({ y }) => y > 510 && y < 890);
    // Some 200 m of it, every 9 m, and nothing of its far side.
    expect(bank.length).toBeGreaterThanOrEqual(20);
    expect(bank.length).toBeLessThanOrEqual(23);
    for (const { x, water } of bank) {
      expect(x).toBe(1027);
      expect(water[0]).toBe(-13.5);
      expect(water[1]).toBeCloseTo(0);
    }
    expect(Math.max(...places.map(({ x }) => x))).toBeLessThan(1100);
  }
});

it('leaves out the trees among houses and by a street', () => {
  const trees = [500, 1500, 2500].map((y) => tree(1040, y));
  const shores = [{ line: down(1000), half: 0 }];
  // Six houses 40 m from the first, and a street 24 m from the second.
  const houses = Array.from({ length: 6 }, (_, i) => ({ x: 1120, y: 490 + 4 * i }));
  const street = [
    { x: 900, y: 1548 },
    { x: 2000, y: 1548 },
  ];
  const left = (all: TilePoint[], ways: TilePoint[][]) =>
    trunks(trees, shores, [], quietPlaces(all, ways, UNIT, 4096)).map(({ y }) => y);
  expect(left(houses, [street])).toEqual([2500]);
  expect(left(houses.slice(1), [])).toEqual([500, 1500, 2500]);
  expect(left([], [street.map(({ x, y }) => ({ x, y: y + 4 }))])).toEqual([500, 1500, 2500]);
});

it('takes it that a town goes on past the edge of the tile', () => {
  const quiet = (count: number, x: number) =>
    quietPlaces(
      Array.from({ length: count }, (_, i) => ({ x: x + 30 + i, y: 2000 })),
      [],
      UNIT,
      4096,
    )({ x, y: 2000 });
  // It sees half of what is around a tree at its edge, so half as many houses are too many.
  expect([quiet(5, 2000), quiet(6, 2000)]).toEqual([true, false]);
  expect([quiet(2, 0), quiet(3, 0)]).toEqual([true, false]);
  // Nor is it quiet right beside a single one.
  expect(quietPlaces([{ x: 2020, y: 2000 }], [], UNIT, 4096)({ x: 2000, y: 2000 })).toBe(false);
});

it('has bushes along the banks of a stream, a river and a pond, on dry land', () => {
  // A stream 6 m wide: one every 24 m, 3 m from its water.
  const stream = found([], [{ line: down(1000), half: 3 }]);
  expect(stream.length).toBeGreaterThanOrEqual(84);
  expect(stream.length).toBeLessThanOrEqual(86);
  for (const { x, radius, water } of stream) expect([x, radius, water[0]]).toEqual([988, BUSH, 3]);
  // Outside of a river, whichever way round its outline goes, but not in the lake it runs into.
  const box = (west: number, north: number, east: number, south: number): TilePoint[] => [
    { x: west, y: north },
    { x: east, y: north },
    { x: east, y: south },
    { x: west, y: south },
    { x: west, y: north },
  ];
  const [river, lake] = [box(1000, 1000, 1200, 2000), box(900, 2000, 1300, 2300)];
  const inside = ({ x, y }: { x: number; y: number }, [a, , c]: TilePoint[]) =>
    x > a!.x && x < c!.x && y > a!.y && y < c!.y;
  for (const outline of [river, [...river].reverse()]) {
    const shores = [outline, lake].map((line) => ({ line, half: 0, area: [line] }));
    const bushes = found([], shores);
    expect(bushes.length).toBeGreaterThan(60);
    expect(bushes.filter((bush) => inside(bush, river) || inside(bush, lake))).toEqual([]);
    for (const { water } of bushes) expect(Math.hypot(...water)).toBeCloseTo(3);
  }
});
