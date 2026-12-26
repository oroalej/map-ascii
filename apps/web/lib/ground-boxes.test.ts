import { expect, it } from 'vitest';
import { groundBoxes } from './ground-boxes';

it('covers every outline of a pack, however deep, and nothing where there is none', () => {
  const ring = (lng: number) => [[lng, 13.6], [lng + 0.01, 13.61], [lng, 13.62]]; // prettier-ignore
  const golf = { outline: ring(123.2), green: { size_m: [20, 16] }, range: { ring: ring(123.25) } };
  expect(
    groundBoxes([
      { golf },
      { ponds: [{ ring: ring(123.1) }] },
      { landfill: { yard: ring(123.3) } },
      { springs: { lawn: ring(123.5) } },
      {},
    ]),
  ).toEqual([
    [123.2, 13.6, 123.26, 13.62],
    [123.1, 13.6, 123.11, 13.62],
    [123.3, 13.6, 123.31, 13.62],
    [123.5, 13.6, 123.51, 13.62],
  ]);
  expect(groundBoxes([])).toBeUndefined();
});
