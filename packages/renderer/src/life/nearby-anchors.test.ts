import { expect, it } from 'vitest';
import { PLACE_CODES } from './geometry';
import { NEARBY, nearbyAnchors } from './nearby-anchors';
import { BANK_STRIDE } from './river-level';

const code = (kind: (typeof PLACE_CODES)[number]) => PLACE_CODES.indexOf(kind);
const bank = (x: number, y: number, begins = 0) => {
  const sample = new Array<number>(BANK_STRIDE).fill(0);
  [sample[0], sample[1], sample[7]] = [x, y, begins];
  return sample;
};
const geo = {
  places: Float32Array.from([
    ...[1000, 1000, code('worship'), 60, 1],
    ...[2000, 1000, code('school'), 900, 1],
    ...[3000, 1000, code('bench'), 0, 0],
    ...[9000, 1000, code('worship'), 60, 1],
  ]),
  markets: Float32Array.from([1500, 1500]),
  banks: Float32Array.from([
    ...bank(100, 100, 1),
    ...bank(110, 100),
    ...bank(100 + NEARBY.bank * 4, 100),
    ...bank(120, 300, 1),
  ]),
};

it('finds the churches, schools, markets and banks of its own tile, with how far they reach', () => {
  const anchors = nearbyAnchors(geo, 4, () => true);
  expect(anchors.map(({ kind, radius }) => [kind, radius])).toEqual([
    ['worship', 15],
    ['school', NEARBY.largest],
    ['market', NEARBY.market],
    ['river', undefined],
    ['river', undefined],
    ['river', undefined],
  ]);
  expect(new Set(anchors.map((a) => a.source)).size).toBe(anchors.length);
});
it('leaves out what nobody has anything to say about', () => {
  expect(nearbyAnchors(geo, 4, (kind) => kind === 'market').map((a) => a.kind)).toEqual(['market']);
  expect(nearbyAnchors(geo, 4, () => false)).toEqual([]);
});
