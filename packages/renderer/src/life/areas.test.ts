import { expect, it } from 'vitest';
import { areasOf, areaTransferables, flatAreasOf, packAreas, restoreAreas, waterOf } from './areas';
import { LifeBuilder, type LifeGeometry } from './geometry';

const ring = (x: number, y: number, size: number) => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size / 3 },
  { x, y },
];
function built(): LifeGeometry {
  const builder = new LifeBuilder();
  builder.area('blocked', [ring(0, 0, 10), ring(2, 1, 0.1)], true);
  builder.area('crossing', [ring(5, 5, 4)], false, [ring(6, 5, 1), ring(7, 5, 1)]);
  builder.area('blocked', [ring(9, 9, 2)], false, undefined, true);
  builder.area('carriageway', [ring(-3, 4096.25, 7)]);
  return builder.finish();
}

it('carries areas between threads as buffers and restores them exactly', () => {
  const geo = built();
  const areas = structuredClone(geo.areas);
  packAreas(geo);
  expect(geo.areas).toBeUndefined();
  const sent = structuredClone(geo, { transfer: areaTransferables(geo.packedAreas!) });
  // The main thread only reads them, and passes them on packed.
  expect(areasOf(sent)).toEqual(areas);
  expect(sent.areas).toBeUndefined();
  expect(restoreAreas(sent).areas).toEqual(areas);
  expect(sent.packedAreas).toBeUndefined();
  const restored = sent.areas;
  expect(restoreAreas(sent).areas).toBe(restored);
  expect(areasOf(sent)).toBe(restored);
});

it('leaves a tile without areas alone', () => {
  const geo = { ...built(), areas: undefined } as unknown as LifeGeometry;
  packAreas(geo);
  expect(geo.packedAreas).toBeUndefined();
  expect(areasOf(restoreAreas(geo))).toBeUndefined();
});

it('reads the water alone, and all areas flat, the same packed or not', () => {
  const geo = built();
  const all = structuredClone(geo.areas!);
  const [loose, flat] = [waterOf(geo), flatAreasOf(geo)];
  packAreas(geo);
  // Only the river, with its island, out of all the rest.
  expect(loose).toEqual([all[0]!.rings]);
  expect(waterOf(geo)).toEqual(loose);
  expect(flatAreasOf(geo)).toEqual(flat);
  expect(flat.kinds).toEqual(all.map(({ kind }) => kind));
  expect(flat.wet).toEqual([true, false, false, false]);
  // Reading leaves the tile packed, as it is passed on.
  expect(geo.areas).toBeUndefined();
  const empty = { ...built(), areas: undefined } as unknown as LifeGeometry;
  expect(waterOf(empty)).toEqual([]);
  expect(flatAreasOf(empty).kinds).toEqual([]);
});
