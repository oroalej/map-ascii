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
      { docks: { bare: ring(123.4), row: { from: [123, 13] } } },
      { springs: { lawn: ring(123.5) } },
      {},
    ]),
  ).toEqual([
    [123.2, 13.6, 123.26, 13.62],
    [123.1, 13.6, 123.11, 13.62],
    [123.3, 13.6, 123.31, 13.62],
    [123.4, 13.6, 123.41, 13.62],
    [123.5, 13.6, 123.51, 13.62],
  ]);
  const works = { things: [{ at: [123.6, 13.6] }, { at: [123.6, 13.6], to: [123.61, 13.6] }], parked: [{ at: [123.6, 13.61] }] }; // prettier-ignore
  expect(groundBoxes([{ works }])).toEqual([[123.6, 13.6, 123.61, 13.61]]);
  expect(groundBoxes([])).toBeUndefined();
});

it('covers all of a garden: its maze lies past the end of the paths', () => {
  const garden = {
    maze: { at: [123.2, 13.6], bearing_deg: 90, cells: [13, 11], cell_m: 5 },
    paths: [[[123.2005, 13.6], [123.202, 13.6]]], // prettier-ignore
    playground: { at: [123.201, 13.599], bearing_deg: 0 },
  };
  const [[west, south, east, north]] = groundBoxes([{ garden }]) as [[number, number, number, number]]; // prettier-ignore
  // Half as long as from one corner of the maze to the other is 42.6 m.
  expect(west).toBeCloseTo(123.2 - 42.6 / 108_200, 4);
  expect(north).toBeCloseTo(13.6 + 42.6 / 111_320, 4);
  expect(east).toBe(123.202);
  expect(south).toBeLessThan(13.599);
});
