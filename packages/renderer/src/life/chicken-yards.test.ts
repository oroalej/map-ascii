import { metersPerUnit } from '@atlas/shared';
import { expect, it } from 'vitest';
import { placeChickens, YARD_STRIDE, YARDS } from './chicken-yards';
import { LifeBuilder, LifeLine } from './geometry';
import { left as tile } from './testing/continuity';

const meters = metersPerUnit(tile);
type Corner = readonly [number, number];
/** A box in meters from the tile's corner. */
const box = (x: number, y: number, w: number, h: number): [Corner, Corner, Corner, Corner] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const units = (corners: readonly Corner[]) =>
  corners.map(([x, y]) => ({ x: x / meters, y: y / meters }));

const SIDE = 4096 * meters;
const HOUSE = { apart: 24, size: 9 };
/** Rows of houses all over the tile, with a street along every other row. */
const homes: ReturnType<typeof box>[] = [];
const streets: Corner[][] = [];
for (let y = 6; y < SIDE - 20; y += HOUSE.apart) {
  for (let x = 6; x < SIDE - 20; x += HOUSE.apart) homes.push(box(x, y, HOUSE.size, HOUSE.size));
  if (streets.length * 2 * HOUSE.apart < y) streets.push([[0, y + 18.5], [SIDE, y + 18.5]]); // prettier-ignore
}
const village = (more: (builder: LifeBuilder) => void = () => {}, houses = homes) => {
  const builder = new LifeBuilder();
  for (const house of houses) builder.area('blocked', [units(house)]);
  for (const street of streets) builder.line(units(street), LifeLine.roadMinor, 5);
  more(builder);
  const geo = builder.finish();
  placeChickens(tile, geo);
  const { yards = [] } = geo;
  return Array.from({ length: yards.length / YARD_STRIDE }, (_, n) => {
    const [x, y, seed, wallX, wallY] = [0, 1, 2, 3, 4].map((k) => yards[n * YARD_STRIDE + k]!);
    return { x: x! * meters, y: y! * meters, seed, wall: [wallX! * meters, wallY! * meters] };
  });
};
/** How far a point is from a box, m; 0 within. */
const off = (
  { x, y }: { x: number; y: number },
  [[left, top], , [right, bottom]]: ReturnType<typeof box>,
) => Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

it('keeps chickens a few meters from a home, off the streets and far from the next ones', () => {
  const yards = village();
  expect(yards.length).toBeGreaterThan(SIDE ** 2 / 200 ** 2);
  for (const [n, yard] of yards.entries()) {
    const nearest = Math.min(...homes.map((home) => off(yard, home)));
    expect(nearest).toBeGreaterThanOrEqual(YARDS.room - 0.05);
    expect(nearest).toBeLessThanOrEqual(YARDS.wall[1] + 0.05);
    for (const [[, y]] of streets as [Corner][])
      expect(Math.abs(yard.y - y)).toBeGreaterThan(2.5 + YARDS.room - 0.05);
    for (const other of yards.slice(0, n))
      expect(Math.hypot(yard.x - other.x, yard.y - other.y)).toBeGreaterThan(YARDS.apart - 0.05);
    // Half of that from the edge: the next tile does not know of them.
    expect(Math.min(yard.x, yard.y, SIDE - yard.x, SIDE - yard.y)).toBeGreaterThan(
      YARDS.apart / 2 - 0.05,
    );
    const [x, y] = yard.wall as [number, number];
    expect(Math.min(...homes.map((home) => off({ x, y }, home)))).toBeLessThan(0.05);
    expect(Math.hypot(yard.x - x, yard.y - y)).toBeGreaterThan(YARDS.wall[0] - 0.05);
  }
  expect(new Set(yards.map(({ seed }) => seed)).size).toBe(yards.length);
});

it('finds the same ones on every visit, whatever stands elsewhere', () => {
  expect(village()).toEqual(village());
});

it('leaves them no room under a crown, on the grounds of a school or in the water', () => {
  const all = village();
  const first = all[0]!;
  const spot = box(first.x - 12, first.y - 12, 24, 24);
  for (const kind of ['parking-exclusion', 'peddler-exclusion', 'carriageway'] as const) {
    const yards = village((builder) => builder.area(kind, [units(spot)]));
    for (const yard of yards) expect(off(yard, spot), kind).toBeGreaterThan(YARDS.room - 0.05);
  }
  const pond = village((builder) => builder.area('blocked', [units(spot)], true));
  for (const yard of pond) expect(off(yard, spot)).toBeGreaterThan(YARDS.room - 0.05);
});

it('has none by a church, along a shopping street or beside anything but homes', () => {
  const all = village();
  const { x, y } = all[0]!;
  const at = units([[x, y]])[0]!;
  const near = (yards: ReturnType<typeof village>, reach: number) =>
    yards.filter((yard) => Math.hypot(yard.x - x, yard.y - y) < reach);
  const church = village((builder) => builder.place(at, 'worship', 10 / meters, true));
  expect(near(church, 10 + YARDS.places - 0.05)).toEqual([]);

  const shops = (count: number) =>
    village((builder) => {
      for (let i = 0; i < count; i++) builder.commerceAt(at, `shop/${i}`);
    });
  expect(near(shops(YARDS.shops.most), 1)).toHaveLength(1);
  expect(near(shops(YARDS.shops.most + 1), YARDS.shops.reach - 0.05)).toEqual([]);

  const halls = homes.filter((_, i) => i % 9 === 0).map(([[x, y]]) => box(x, y, 40, 30)); // prettier-ignore
  expect(village(undefined, halls)).toEqual([]);
  expect(village(undefined, [])).toEqual([]);
});
