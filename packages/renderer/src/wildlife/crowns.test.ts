import { expect, it } from 'vitest';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import { crownsIn, giantsOf } from './crowns';
import { ACACIA, grown, MANGO, orchard, yearOf } from './orchard-testing';

const grove = grown([-20, 0, 4, MANGO], [20, 0, 14, ACACIA], [70, 0, 4, MANGO]);
const at = giantsOf([grove], orchard)[0]!.at;
const [lng, lat] = at;
/** Some 50 m to every side of the giant. */
const near = [lng - 0.00046, lat - 0.00046, lng + 0.00046, lat + 0.00046] as const;
const found = (bounds: Parameters<typeof crownsIn>[1], beyond = 0, tiles = [grove]) =>
  crownsIn(tiles, bounds, orchard, yearOf(), beyond, () => true).map(({ radius }) => Math.round(radius)); // prettier-ignore

it('finds the crowns in the view, and a little outside it where asked', () => {
  expect(found([...near])).toEqual([4, 14]);
  expect(found([...near], 30)).toEqual([4, 14, 4]);
  expect(crownsIn([grove], [...near], orchard, yearOf(), 0, ({ kind }) => kind > 0)).toHaveLength(
    1,
  );
});

it('counts a tree in the margin of two tiles once', () => {
  const { tile } = grove;
  const edge = tileToLngLat(tile, { x: EXTENT + 10, y: EXTENT / 2 });
  const records = Float32Array.from([EXTENT + 10, EXTENT / 2, 60, 6, 9, MANGO]);
  const next = { ...tile, x: tile.x + 1 };
  const both = [
    { tile, mesh: { trees: { records } } },
    {
      tile: next,
      mesh: { trees: { records: Float32Array.from([10, EXTENT / 2, 60, 6, 9, MANGO]) } },
    },
  ];
  const round = [edge[0] - 0.0003, edge[1] - 0.0003, edge[0] + 0.0003, edge[1] + 0.0003] as const;
  expect(crownsIn(both, [...round], orchard, yearOf(), 0, () => true)).toHaveLength(1);
});
