import { expect, it } from 'vitest';
import { MOST_BILLBOARDS, runtimeBillboards } from './billboards';
import { Billboard, City } from './schemas';

const board = {
  id: 'main-road',
  at: [123.19, 13.62] as [number, number],
  facing: 90,
  single: true,
  source: 'Illustrative: an example.',
};
const accepts = (over: object) => Billboard.safeParse({ ...board, ...over }).success;

it('takes a billboard with a place, a way it faces and a source', () => {
  expect(accepts({})).toBe(true);
  expect(accepts({ width: 18, single: undefined })).toBe(true);
  expect(accepts({ source: undefined })).toBe(false);
  expect(accepts({ facing: 360 })).toBe(false);
  expect(accepts({ width: 60 })).toBe(false);
  expect(accepts({ id: 'Main Road' })).toBe(false);
});

it('takes each once, and only so many', () => {
  const { billboards } = City.shape;
  const many = (of: number) => Array.from({ length: of }, (_, i) => ({ ...board, id: `b-${i}` }));
  expect(billboards.safeParse(many(MOST_BILLBOARDS)).success).toBe(true);
  expect(billboards.safeParse(many(MOST_BILLBOARDS + 1)).success).toBe(false);
  expect(billboards.safeParse([board, board]).success).toBe(false);
});

it('ships only what the map draws', () => {
  const { source: _source, ...drawn } = board;
  expect(runtimeBillboards([board])).toEqual([drawn]);
});
