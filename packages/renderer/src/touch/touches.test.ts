import { expect, it } from 'vitest';
import { Touches, type Touch } from './touches';

const touch = (seconds: number): Touch => ({ at: [0, 0], seconds, layer: 'over' });

it('keeps each touch as long as it takes, and the newest when there are too many', () => {
  const touches = new Touches();
  touches.add([touch(1), touch(3)], 1000);
  expect(touches.now(1500).map(({ age }) => age)).toEqual([0.5, 0.5]);
  expect(touches.now(2500).map(({ seconds }) => seconds)).toEqual([3]);
  expect(touches.now(4000)).toEqual([]);
  touches.add(
    Array.from({ length: 20 }, () => touch(9)),
    5000,
  );
  const live = touches.now(5000);
  expect(live).toHaveLength(12);
  expect(new Set(live.map(({ id }) => id)).size).toBe(12);
  touches.clear();
  expect(touches.now(5000)).toEqual([]);
});

it('puts a new one in the place of its forerunner', () => {
  const touches = new Touches();
  touches.add([{ ...touch(3), key: 'a' }, { ...touch(4), key: 'b' }, touch(5)], 0);
  touches.add([{ ...touch(6), key: 'a' }, touch(7)], 1000);
  expect(touches.now(1000).map(({ seconds }) => seconds)).toEqual([4, 5, 6, 7]);
});

it('counts clicks on the same thing until it has been left alone', () => {
  const touches = new Touches();
  expect([touches.press('a', 0), touches.press('a', 5000), touches.press('b', 5000)]).toEqual([
    0, 1, 0,
  ]);
  expect(touches.press('a', 16_000)).toBe(2);
  expect(touches.press('a', 40_000)).toBe(0);
});
