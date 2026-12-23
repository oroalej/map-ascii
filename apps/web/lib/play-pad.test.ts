// @vitest-environment node
import { expect, it } from 'vitest';
import { PAD_DEAD, PAD_FAST, padSteer } from './play-pad';

const R = 60;
const length = (steer: ReturnType<typeof padSteer>) => Math.hypot(steer!.x, steer!.y);

it('asks for nothing in the middle, and gently just past it', () => {
  expect(padSteer(0, 0, R)).toBeNull();
  expect(padSteer(PAD_DEAD * R, 0, R)).toBeNull();
  const gentle = padSteer(0, -PAD_DEAD * R - 1, R)!;
  expect(gentle.y).toBeGreaterThan(0);
  expect(gentle.y).toBeLessThan(0.05);
  expect(gentle.fast).toBe(false);
  // Before it is laid out.
  expect(padSteer(0, 0, 0)).toBeNull();
});

it('points right and up, whichever way the thumb goes', () => {
  expect(padSteer(R, 0, R)).toEqual({ x: 1, y: 0, by: 'aim', fast: true });
  expect(padSteer(0, R, R)).toEqual({ x: 0, y: -1, by: 'aim', fast: true });
  const diagonal = padSteer(-R / 3, -R / 3, R)!;
  expect(diagonal.x).toBeCloseTo(-diagonal.y);
  expect(diagonal.y).toBeGreaterThan(0);
});

it('is at full stride before the rim, fast near it, and no longer than 1 beyond it', () => {
  const near = padSteer(PAD_FAST * R - 0.5, 0, R)!;
  expect(near.fast).toBe(false);
  expect(near.x).toBeCloseTo(1, 1);
  expect(padSteer(PAD_FAST * R, 0, R)).toMatchObject({ x: 1, fast: true });
  expect(length(padSteer(3 * R, 4 * R, R))).toBeCloseTo(1);
  let last = 0;
  for (let far = 0; far <= 1.5 * R; far += 1) {
    const now = padSteer(far, 0, R)?.x ?? 0;
    expect(now).toBeGreaterThanOrEqual(last);
    last = now;
  }
});
