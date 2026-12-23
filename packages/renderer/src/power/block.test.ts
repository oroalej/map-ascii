import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { BLOCK, blockAround, type StreetTile } from './block';
import { orderAt, type Block } from './outage';

const tile = { z: 15, x: 27594, y: 15132 };
/** Places are in meters from the lamp, to the east and to the south. */
type Meters = readonly [number, number];
const units = ([x, y]: Meters) =>
  [EXTENT / 2 + x / metersPerUnit(tile), EXTENT / 2 + y / metersPerUnit(tile)] as const;
const place = (at: Meters) => {
  const [x, y] = units(at);
  return tileToLngLat(tile, { x, y });
};

const streets = (...lines: [kind: number, ...points: Meters[]][]): StreetTile => {
  const points = lines.map(([, ...line]) => line);
  return {
    tile,
    life: {
      coords: Float32Array.from(points.flat().flatMap(units)),
      starts: Uint32Array.from([0, ...points.map((_, i) => points.slice(0, i + 1).flat().length)]),
      kinds: Uint8Array.from(lines.map(([kind]) => kind)),
    },
  };
};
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
