import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { BLOCK, blockAround, blockAt, type StreetTile } from './block';
import { orderAt, type Block } from './outage';
import { gridOf, place, streets, type Meters } from './testing/streets';

/** The lamp's street runs 4 m to the south of it. */
const around = (...tiles: StreetTile[]) =>
  blockAround({ at: place([0, 0]), center: place([0, 4]) }, tiles);
const has = (block: Block, at: Meters) => orderAt(block, place(at)) > 0;
const area = ({ order }: Block) => order.filter(Boolean).length * BLOCK.cell ** 2;

const { roadMajor, roadMinor, river, path } = LifeLine;

it('has the ground on the lamp’s side out to the middles of the streets about it', () => {
  const block = around(
    streets(
      [roadMinor, [-150, 4], [150, 4]],
      [roadMinor, [-150, -76], [150, -76]],
      [roadMinor, [-60, -150], [-60, 150]],
      [roadMinor, [60, -150], [60, 150]],
      [path, [-60, -40], [60, -40]],
    ),
  );
  for (const inside of [
    [0, 0],
    [0, 3],
    [-56, -4],
    [56, -72],
    [-56, -72],
  ] as const)
    expect(has(block, inside)).toBe(true);
  for (const outside of [
    [0, 9],
    [66, -30],
    [-66, -30],
    [0, -82],
  ] as const)
    expect(has(block, outside)).toBe(false);
});

it('lets no street that runs at a slant through', () => {
  const [cos, sin] = [Math.cos(0.5), Math.sin(0.5)];
  const turned = ([x, y]: Meters): Meters => [x * cos - y * sin, x * sin + y * cos];
  const line = (...points: Meters[]) => [roadMinor, ...points.map(turned)] as [number, ...Meters[]];
  const block = around(
    streets(
      line([-150, 4], [150, 4]),
      line([-150, -76], [150, -76]),
      line([-60, -150], [-60, 150]),
      line([60, -150], [60, 150]),
    ),
  );
  expect(has(block, turned([50, -66]))).toBe(true);
  // Its own ground and half a cell or so about it.
  expect(area(block)).toBeGreaterThan(120 * 80);
  expect(area(block)).toBeLessThan(125 * 85);
});

it('takes the next block in as well when it is a small one, but not over a main road or a river', () => {
  const next = (kind: number) =>
    around(
      streets(
        [roadMajor, [-150, 4], [150, 4]],
        [kind, [-150, -36], [150, -36]],
        [roadMajor, [-150, -126], [150, -126]],
        [roadMajor, [-30, -150], [-30, 150]],
        [river, [30, -150], [30, 150]],
      ),
    );
  expect(has(next(roadMinor), [0, -80])).toBe(true);
  expect(has(next(roadMajor), [0, -80])).toBe(false);
  expect(has(next(river), [0, -80])).toBe(false);
  expect(has(next(roadMinor), [40, -20])).toBe(false);
  expect(has(next(roadMinor), [0, 9])).toBe(false);
});

it('ends by itself where there is no street', () => {
  const block = around();
  expect(has(block, [85, 0]) && has(block, [0, -85])).toBe(true);
  for (let turn = 0; turn < 6.28; turn += 0.1)
    expect(has(block, [112 * Math.cos(turn), 112 * Math.sin(turn)])).toBe(false);
  expect(area(block)).toBeLessThan(BLOCK.most * 1.01);
});

it('counts from the lamp outwards, in every direction as far', () => {
  const block = around();
  expect(orderAt(block, place([0, 0]))).toBe(1);
  expect(Math.max(...block.order)).toBe(255);
  for (const away of [30, 60, 90])
    for (const [x, y] of [
      [1, 0],
      [0, -1],
      [0.7, 0.7],
      [-0.9, 0.4],
    ] as const) {
      const meters = (orderAt(block, place([x * away, y * away])) / 255) * block.far;
      expect(Math.abs(meters - away)).toBeLessThan(0.1 * away + BLOCK.cell);
    }
});

it('is the one that is clicked, on whichever side of its streets, and not the next', () => {
  const town = [gridOf(roadMinor, 120, 80)];
  const clicked = (at: Meters) => blockAt(place(at), town);
  const block = clicked([10, -30]);
  expect([has(block, [10, -30]), has(block, [-50, -70]), has(block, [10, 20]), has(block, [90, -30])]).toEqual([true, true, false, false]); // prettier-ignore
  expect(area(block)).toBeGreaterThan(BLOCK.clicked);
  // A click on the street is for a block beside it, and one where no street is still darkens something.
  expect(area(clicked([10, 4]))).toBeGreaterThan(BLOCK.clicked);
  expect(has(blockAt(place([0, 0]), []), [0, 0])).toBe(true);
});
