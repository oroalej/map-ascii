// @vitest-environment node
import { expect, it } from 'vitest';
import { PAD_DEAD, PAD_FAST, padSteer } from './play-pad';

const R = 60;
const length = (steer: ReturnType<typeof padSteer>) => Math.hypot(steer!.x, steer!.y);

it('asks for nothing in the middle, and gently just past it', () => {
  expect(padSteer(0, 0, R, 'wheel')).toBeNull();
  expect(padSteer(PAD_DEAD * R, 0, R, 'wheel')).toBeNull();
  const gentle = padSteer(0, -PAD_DEAD * R - 1, R, 'wheel')!;
  expect(gentle.y).toBeGreaterThan(0);
  expect(gentle.y).toBeLessThan(0.05);
  expect(gentle.fast).toBe(false);
  // Before it is laid out.
  expect(padSteer(0, 0, 0, 'wheel')).toBeNull();
});

it('asks for what is right and up, whichever way the thumb goes', () => {
  expect(padSteer(R, 0, R, 'wheel')).toEqual({ x: 1, y: 0, by: 'wheel', fast: true });
  expect(padSteer(0, R, R, 'wheel')).toEqual({ x: 0, y: -1, by: 'wheel', fast: true });
  const diagonal = padSteer(-R / 3, -R / 3, R, 'wheel')!;
  expect(diagonal.x).toBeCloseTo(-diagonal.y);
  expect(diagonal.y).toBeGreaterThan(0);
  expect(padSteer(R, 0, R, 'aim')!.by).toBe('aim');
});

it('goes straight when the thumb is only a little aside, and more aside from there on', () => {
  const at = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return padSteer(Math.sin(angle) * R, -Math.cos(angle) * R, R, 'wheel')!;
  };
  for (const aside of [-10, 0, 10]) {
    expect(at(aside)).toMatchObject({ x: 0, y: 1 });
    expect(at(90 + aside)).toMatchObject({ x: 1, y: 0 });
    expect(at(180 + aside)).toMatchObject({ x: 0, y: -1 });
  }
  let last = 0;
  for (let degrees = 1; degrees <= 90; degrees++) {
    const now = at(degrees);
    expect(length(now)).toBeCloseTo(1);
    expect(now.x).toBeGreaterThanOrEqual(last);
    // Never with a jump.
    expect(now.x - last).toBeLessThan(0.05);
    last = now.x;
  }
  expect(at(45).x).toBeCloseTo(Math.SQRT1_2);
});

it('is at full stride before the rim, fast near it, and no longer than 1 beyond it', () => {
  const near = padSteer(PAD_FAST * R - 0.5, 0, R, 'wheel')!;
  expect(near.fast).toBe(false);
  expect(near.x).toBeCloseTo(1, 1);
  expect(padSteer(PAD_FAST * R, 0, R, 'wheel')).toMatchObject({ x: 1, fast: true });
  expect(length(padSteer(3 * R, 4 * R, R, 'wheel'))).toBeCloseTo(1);
  let last = 0;
  for (let far = 0; far <= 1.5 * R; far += 1) {
    const now = padSteer(far, 0, R, 'wheel')?.x ?? 0;
    expect(now).toBeGreaterThanOrEqual(last);
    last = now;
  }
});
