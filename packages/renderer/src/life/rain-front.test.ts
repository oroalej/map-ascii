import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import {
  beginFront,
  behindFront,
  FRONT,
  poursAt,
  type RainFront,
  type Seen,
  stepFront,
} from './rain-front';
import type { Meters } from './sky';
import { SPLASHES, splashesAt } from './splashes';

const MIDDLE = [123.19, 13.62] as const;
const { from } = localMetricProjection(MIDDLE);
const seen: Seen = { at: MIDDLE, half: [400, 250] };
/** Out of the northeast, to the southwest. */
const WAY: Meters = [-0.8, 0.6];
/** So many meters down its way from the middle. */
const down = (meters: number) => from([WAY[0] * meters, -WAY[1] * meters]);
/** Goes on for so long, in steps of a frame or so. */
const after = (front: RainFront, seconds: number, view = seen) => {
  let now: RainFront | undefined = front;
  for (let t = 0; t < seconds && now; t += 0.05) now = stepFront(now, 0.05, view, 0.9);
  return now;
};

it('comes in on the side the wind blows from, and is over all that is seen within seconds', () => {
  const front = beginFront(seen, WAY, 0.9);
  const reach = 0.8 * 400 + 0.6 * 250;
  expect(behindFront(front, down(-reach + 5))).toBeCloseTo(-5, 0);
  expect(behindFront(front, down(-reach - 5))).toBeCloseTo(5, 0);
  const half = after(front, FRONT.crosses / 2)!;
  expect(behindFront(half, down(-200))).toBeGreaterThan(0);
  expect(behindFront(half, down(200))).toBeLessThan(0);
  expect(behindFront(after(front, FRONT.crosses)!, down(reach))).toBeGreaterThan(0);
  expect(after(front, 2 * FRONT.crosses)).toBeUndefined();
});

it('pours at once behind its edge, and not at all before it', () => {
  const front = beginFront(seen, WAY, 0.9);
  for (const behind of [-1, 0]) expect(poursAt(front, behind)).toBeCloseTo(0);
  expect(poursAt(front, FRONT.pours * front.speed)).toBeCloseTo(0.9);
  expect(poursAt(front, 1e4)).toBeCloseTo(0.9);
});

it('stays where it is on the ground when the view moves, and ends however far that goes', () => {
  const front = after(beginFront(seen, WAY, 0.9), 3)!;
  const place = down(120);
  const moved = { ...seen, at: down(300) };
  expect(behindFront(stepFront(front, 0, moved, 0.9)!, place)).toBe(behindFront(front, place));
  expect(after(front, FRONT.most, { at: MIDDLE, half: [9e4, 9e4] })).toBeUndefined();
});

it('goes no slower than a rain does, however close the view is', () => {
  expect(beginFront({ at: MIDDLE, half: [20, 12] }, WAY, 1).speed).toBe(FRONT.slowest);
});

it('has no place light up more than twice in a second', () => {
  const dice = [0, 0.5, 1];
  const all = dice.flatMap((a) => dice.flatMap((b) => [0, 1].map((c) => splashesAt([a, b, c]))));
  for (const [first, second = Infinity] of all) {
    expect(first).toBeGreaterThanOrEqual(0);
    // One is over before the next begins, and there is no third.
    expect(second - first!).toBeGreaterThan(SPLASHES.seconds);
    if (second < Infinity) expect(second + SPLASHES.seconds).toBeLessThan(SPLASHES.over + 0.01);
  }
  // The rain comes into sight only once, while the first is still there.
  expect(SPLASHES.before).toBeLessThan(SPLASHES.first[0] + SPLASHES.seconds);
});
