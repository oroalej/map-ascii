import { expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { TreeTile } from '../species';
import type { StreetFixture } from './fixtures';
import { CROWN_FROM, PALM_FROM, stillCasters, tileAt } from './still-casters';

const tile = tileAt(123.19, 13.62);
const unit = metersPerUnit(tile);
const place = (east: number, south: number) =>
  tileToLngLat(tile, { x: 2048 + east / unit, y: 2048 + south / unit });
const at = ({ x, y }: { x: number; y: number }) => [x, y].map((n) => Math.round((n - 2048) * unit));

it('finds the tile a place is in', () => {
  const { x, y } = lngLatToTile(tile, 123.19, 13.62);
  for (const n of [x, y]) expect(n >= 0 && n < 4096).toBe(true);
});

it('has the posts in the street and the trunks of trees, each once', () => {
  const lamp = { kind: 'streetlight', base: place(0, 0), tip: place(0, 3) };
  const pole = { kind: 'utility-pole', pole: { at: place(10, 0) } };
  const signal = { kind: 'signal', base: place(20, 0), tip: place(20, 2) };
  const other = { kind: 'palay', from: place(30, 0), to: place(40, 0) };
  const fixtures = [lamp, { ...signal, base: lamp.base }, pole, signal, other] as unknown as StreetFixture[]; // prettier-ignore
  const tree = (east: number, high: number) => [2048 + east / unit, 2048 + 5 / unit, 3 / unit, high, 7, 0]; // prettier-ignore
  const grove = (...trees: number[][]): TreeTile => ({
    tile,
    mesh: { trees: { records: Float32Array.from(trees.flat()) } },
  });
  // The second tile has one of the first's too.
  const palm = (_: number, kind: number) => kind === 1;
  const tiles = [grove(tree(0, 8), tree(8, 30), [...tree(16, 9).slice(0, 5), 1]), grove(tree(8, 30)), { tile, mesh: {} }]; // prettier-ignore
  const found = stillCasters(fixtures, tiles, tile, palm);
  const trunks = found.filter(({ trunk }) => trunk);
  expect(found.filter(({ trunk }) => !trunk).map(at)).toEqual([[0, 0], [10, 0], [20, 0]]); // prettier-ignore
  expect(trunks.map(at)).toEqual([[0, 5], [8, 5], [16, 5]]); // prettier-ignore
  // A trunk goes up to where the leaves begin.
  expect(trunks.map(({ to }) => to)).toEqual([8 * CROWN_FROM, 30 * CROWN_FROM, 9 * PALM_FROM]);
  expect(trunks[0]!.half).toBeLessThan(trunks[1]!.half);
});
