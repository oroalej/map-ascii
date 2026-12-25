import { expect, it } from 'vitest';
import type { LiveTouch } from '../touch/touches';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';
import { driftwood } from './driftwood';
import type { Post, Way } from './ways';

const PER_LAT = 1 / 111_320,
  PER_LNG = PER_LAT / Math.cos((13.62 * Math.PI) / 180);
const place = (x: number, y: number): LngLat => [123.19 + x * PER_LNG, 13.62 - y * PER_LAT];
/** 300 m of a river that runs east, 40 m wide, with a bridge's post at its start. */
const WAY: Way = {
  ...{ seed: 7, start: 0 },
  steps: Array.from({ length: 34 }, (_, i) => ({
    ...{ at: place(i * 9, 0), east: 1, south: 0, along: i * 9 },
    ...{ left: 20, right: 20, share: 0 },
  })),
};
const POST: Post = { at: place(20, 0), east: 1, south: 0, deck: 4, share: 0, seed: 3, went: 50 };
const VIEW = [...place(-10, 60), ...place(310, -60)] as unknown as [number, number, number, number];
const at = (went: number, wild = 1, wide = 0.7) =>
  driftwood({ ways: [WAY], posts: [POST], wild }, went, { bounds: VIEW, wide, time: went / 3 });
const eastOf = ({ at: [lng] }: LiveTouch) => (lng - 123.19) / PER_LNG;

it('has branches in the river that go down it with the water, and leaves round a whirlpool', () => {
  const touches = at(100);
  expect(touches.length).toBeGreaterThan(5);
  for (const { at, layer } of touches) {
    expect(inside(VIEW, at, 30)).toBe(true);
    expect(layer).toBe('water');
  }
  expect(new Set(touches.map(({ id }) => id)).size).toBe(touches.length);
  // The same ones a second later, those that are carried a few meters on.
  const after = new Map(at(103).map((touch) => [touch.id, eastOf(touch)]));
  const moved = touches.flatMap((touch) => {
    const on = after.get(touch.id);
    return on === undefined ? [] : [on - eastOf(touch)];
  });
  expect(moved.filter((by) => by > 2 && by < 4).length).toBeGreaterThan(0);
  expect(moved.every((by) => Math.abs(by) < 12)).toBe(true);
});

it('draws none from so far up that they are no more than dots', () => {
  expect(at(100, 1, 20)).toEqual([]);
});
