import type { Quarter } from '@atlas/shared';
import { expect, it } from 'vitest';
import { lotsOf } from '../life/empty-lots';
import { emptyLots, LotFront, LotKind, LOTS, lotBars, type LotBar } from './empty-lots';
import { buildingsNear } from './road-lines';
import type { TilePoint } from './tile-space';

/** A unit is a quarter of a meter, and a tile 1 km wide. */
const UNIT = 0.25;
const EXTENT = 4096;
const line = (y: number, from = 0, to = EXTENT): TilePoint[] => [{ x: from, y }, { x: to, y }]; // prettier-ignore
const streets = Array.from({ length: 12 }, (_, i) => ({ line: line(200 + 320 * i), half: 3 }));
const box = (x: number, y: number, wide: number, tall: number): TilePoint[] =>
  [[x, y], [x + wide, y], [x + wide, y + tall], [x, y + tall], [x, y]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
const lots = (
  bars: LotBar[] = [],
  { quarter = 'town', houses = [], on = streets }: { quarter?: Quarter; houses?: TilePoint[][]; on?: typeof streets } = {}, // prettier-ignore
) => {
  const near = buildingsNear(houses.map((ring) => [ring]), UNIT); // prettier-ignore
  return lotsOf(emptyLots(on, near, bars, () => quarter, UNIT, EXTENT));
};

it('lie along the streets, behind the walk, as large as a lot', () => {
  const all = lots();
  expect(all.length).toBeGreaterThan(30);
  for (const { front, back, half, deep } of all) {
    expect(2 * half).toBeGreaterThanOrEqual(LOTS.wide[0]);
    expect(2 * half).toBeLessThanOrEqual(LOTS.wide[1]);
    expect(deep).toBeGreaterThanOrEqual(LOTS.deep[0]);
    expect(deep).toBeLessThanOrEqual(LOTS.deep[1]);
    expect(Math.hypot(back[0] - front[0], back[1] - front[1]) * UNIT).toBeCloseTo(deep, 1);
    const off = Math.min(...streets.map(({ line }) => Math.abs(line[0]!.y - front[1]))) * UNIT;
    expect(off).toBeCloseTo(3 + LOTS.back, 1);
  }
  // Some of each kind, and with each front.
  expect(new Set(all.map(({ kind }) => kind))).toEqual(new Set(Object.values(LotKind)));
  expect(new Set(all.map(({ fence }) => fence))).toEqual(new Set(Object.values(LotFront)));
});

it('never lie over one another, nor on anything that the map has there', () => {
  const pond = box(1000, 0, 800, EXTENT),
    house = box(2400, 0, 800, EXTENT);
  const clear = (all: ReturnType<typeof lots>, from: number, to: number) => {
    for (const { front, half } of all) {
      expect(front[0] + half / UNIT <= from || front[0] - half / UNIT >= to).toBe(true);
    }
  };
  clear(lots([{ rings: [pond] }]), 1000, 1800);
  clear(lots([], { houses: [house] }), 2400, 3200);
  const all = lots();
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) {
      const aside = Math.abs(a.front[0] - b.front[0]) * UNIT >= a.half + b.half;
      const [top, low] = [a, b].map(({ front, back }) => [Math.min(front[1], back[1]), Math.max(front[1], back[1])] as const) as [[number, number], [number, number]]; // prettier-ignore
      expect(aside || top[1] <= low[0] || low[1] <= top[0]).toBe(true);
    }
});

it('are fewer in the center, and none among the fields or on a street that is walled in', () => {
  expect(lots([], { quarter: 'center' }).length).toBeLessThan(lots().length);
  expect(lots([], { quarter: 'country' })).toEqual([]);
  expect(lots([{ rings: [box(0, 0, EXTENT, EXTENT)] }])).toEqual([]);
});

it('are the same on every visit, and whichever tile finds none has no records', () => {
  expect(lots()).toEqual(lots());
  expect(emptyLots([], buildingsNear([], UNIT), [], () => 'town', UNIT, EXTENT)).toBeUndefined();
});

it('keeps off every area but those that only have a name, off lines, and off the drives', () => {
  const feature = (type: number, cls: string, x: number) => ({
    feature: { type, properties: { class: cls } },
    rings: [[{ x, y: 0 }]],
  });
  const bars = lotBars(
    [feature(3, 'park', 1), feature(3, 'admin_barangay', 2), feature(2, 'rail', 3), feature(2, 'powerline', 4)], // prettier-ignore
    Float32Array.from([5, 6, 7, 8, 1.5, 0, 0, 0, 0, 0]),
  );
  expect(bars.map(({ rings, half }) => [rings[0]![0]!.x, half])).toEqual([[1, undefined], [3, 3], [5, 1.5]]); // prettier-ignore
  // The grass that satellites see may be such a lot, but no wood of theirs is.
  const wild = (cls: string) => ({ feature: { type: 3, properties: { class: cls, wild: true } }, rings: [box(0, 0, 9, 9)] }); // prettier-ignore
  expect(lotBars([wild('grass'), wild('trees')], undefined)).toHaveLength(1);
});
