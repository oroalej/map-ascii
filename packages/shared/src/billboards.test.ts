import { expect, it } from 'vitest';
import { MOST_BILLBOARDS, runtimeBillboards } from './billboards';
import { Billboard, City } from './schemas';

const board = {
  low: 8,
  top: 16,
  foot: 5,
  empty: true,
  id: 'main-road',
  at: [123.19, 13.62] as [number, number],
  facing: 90,
  single: true,
  lamps: { top: [0.2, 0.5], reach: 1 },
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

it('takes one on a roof, whose lower edge is over it and under its upper one', () => {
  expect(accepts({ foot: 13, low: 15, top: 24.1 })).toBe(true);
  expect(accepts({ foot: 13 })).toBe(false);
  expect(accepts({ foot: 16, low: 15, top: 24 })).toBe(false);
  expect(accepts({ low: 14, top: 9 })).toBe(false);
  expect(accepts({ top: 40 })).toBe(false);
});

it('takes lamps along its upper and its lower edge, or none', () => {
  expect(accepts({ lamps: {} })).toBe(true);
  expect(accepts({ lamps: { top: [0, 1], foot: [0.5], reach: 0.5 } })).toBe(true);
  expect(accepts({ lamps: { top: [1.2] } })).toBe(false);
  expect(accepts({ lamps: { top: [] } })).toBe(false);
  expect(accepts({ lamps: { foot: [0.1, 0.3, 0.5, 0.7, 0.9] } })).toBe(false);
  expect(accepts({ lamps: { reach: 0 } })).toBe(false);
});
