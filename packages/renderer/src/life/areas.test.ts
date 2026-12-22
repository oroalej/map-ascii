import { expect, it } from 'vitest';
import { areasOf, areaTransferables, packAreas, restoreAreas } from './areas';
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
