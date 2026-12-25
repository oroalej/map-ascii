import { expect, it } from 'vitest';
import { ringingDue, strokesOf } from './bells';

const hours = { angelus: ['12:00'], worship: [{ weekdays: [0], times: ['12:00', '09:00'] }] };
const at = (minutes: number, weekday = 0) => ringingDue(hours, { minutes, weekday });

it('rings the Angelus at its time, also when a Mass starts then, and for services on their days', () => {
  expect(at(12 * 60)?.strokes).toHaveLength(9);
  expect(at(12 * 60 + 1.9)?.time).toBe(at(12 * 60)?.time);
  expect(at(9 * 60)?.strokes).toHaveLength(8);
  expect([at(9 * 60, 1), at(12 * 60 + 2), at(12 * 60 - 1)]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(ringingDue({}, { minutes: 0, weekday: 0 })).toBeUndefined();
});

it('has every church pull its bell at a pace of its own', () => {
  const [a, b] = ['near', 'east'].map((id) => strokesOf(id, [0, 10]));
  expect(a![0]).toBe(0);
  expect(a![1]).not.toBe(b![1]);
  for (const [, last] of [a!, b!]) expect(Math.abs(last! - 10)).toBeLessThanOrEqual(0.3);
});
