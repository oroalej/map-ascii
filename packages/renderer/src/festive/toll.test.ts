import { expect, it } from 'vitest';
import { Toll } from './toll';

it('rings at its times only, once each, also while the clock stands still', () => {
  const toll = new Toll([0, 2, 4]);
  const times = [210, 240];
  /** How many strokes begin in 100 s, looked at ten times a second. */
  const strokes = (minutes: number, from: number) => {
    const ids = new Set<number>();
    for (let time = from; time < from + 100; time += 0.1) {
      const stroke = toll.step(times, minutes, time);
      if (stroke && stroke.age < 0.8) ids.add(stroke.id);
    }
    return [...ids];
  };
  expect(strokes(209, 0)).toEqual([]);
  const first = strokes(210, 100);
  expect(first).toHaveLength(3);
  expect(strokes(211, 200)).toEqual([]);
  expect(strokes(225, 300)).toEqual([]);
  const second = strokes(240, 400);
  expect(second).toHaveLength(3);
  expect(second.some((id) => first.includes(id))).toBe(false);
  expect(toll.step(undefined, 210, 500)).toBeUndefined();
  // Chosen again after another hour that nobody heard it in, it rings anew.
  expect(strokes(210, 600)).toHaveLength(3);
  toll.watch(times, 210);
  expect(strokes(210, 700)).toEqual([]);
  toll.watch(times, 720);
  expect(strokes(210, 800)).toHaveLength(3);
});
