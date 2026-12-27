import { expect, it } from 'vitest';
import { KINDS, Upright } from '../shaders/drawings/upright';
import { boxOf, steady, STEEL_RIM, TOP, TOP_PICTURES, topOf } from './board-top';
import { pictures, tileAround, UPRIGHT_STRIDE, Uprights, type Spot } from './upright';

it('is as large as it is close by, and at least so large that it is made out', () => {
  // A character covers half a meter by one, and then four by eight.
  expect(boxOf(6, [0.25, 0.5])).toEqual({ half: 6, deep: TOP.deep });
  const far = boxOf(6, [1.5, 3]);
  expect(far.half).toBe(9);
  expect(far.deep).toBe(3);
  // From so far that it would cover the block it stands in it stays small.
  expect(boxOf(6, [10, 20]).half).toBe(12);
});

it('stays the same while a zoom moves by less than is seen', () => {
  expect(steady([0.5, 1])).toEqual(steady([0.501, 1.002]));
  expect(steady([0.5, 1])).not.toEqual(steady([0.55, 1.1]));
  expect(steady([0.5, 1])[1]).toBeCloseTo(1, 1);
});

it('has a rim on either side at its upper edge, in the color of what hangs there, over ground kept clear', () => {
  const list = new Uprights(pictures({ ...TOP_PICTURES, word: ['p', '', '#A#', '', ''] }));
  list.begin(tileAround({ lng: 123.19, lat: 13.62 }));
  const spot = (right: number, front: number, high: number): Spot => [right * list.meter, front * list.meter, high]; // prettier-ignore
  topOf<'word'>(list, spot, { half: 6, deep: 1 }, [5, 11], [{ ink: 0x800000, lit: 1, words: 'word' }, STEEL_RIM], [0.5, 1]); // prettier-ignore
  const records = Array.from({ length: list.length / UPRIGHT_STRIDE }, (_, i) => [
    ...list.list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE),
  ]);
  const [ground, steel] = records.filter((one) => one[9]! % KINDS === Upright.sheet);
  expect([ground![2], steel![2]]).toEqual([5, 11]);
  expect(ground![3]!).toBeGreaterThan(steel![3]!);
  const [front, back] = records.filter((one) => one[9]! % KINDS === Upright.line).slice(-2);
  // A dark color is as bright as it gets, or a row of single characters would be lost.
  expect(front![12]).toBe(0xff0000);
  expect(list.pictures.names[front![10]! - 256]).toBe('word');
  expect(list.pictures.names[back![10]! - 256]).toBe('bar');
  expect(front![1]! / list.meter).toBeCloseTo(1);
  expect(back![1]! / list.meter).toBeCloseTo(-1);
  // They are lit, and keep no more of the ground clear than the ground sheet does.
  expect([front![11], back![11]]).toEqual([-1, expect.closeTo(-TOP.unlit)]);
});
