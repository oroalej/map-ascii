// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Flasher, HALF_BLINK } from './flasher';
import { scene } from './scene.test-utils';

const METER = 1 / 111_200;
const at = (east: number, lit = 0) => ({ lng: east * METER, lat: 0, lit });
/** What is told at a look every quarter of a second, with when each tick is heard. */
const listen = (over: Partial<Surroundings>, looks = 1, from = 0, lit = 0) => {
  const flasher = new Flasher();
  return Array.from({ length: looks }, (_, i) => from + i / 4).flatMap((now, i) => {
    // Known a little too early or too late, by turns.
    const since = ((((now - lit) % 1) + 1) % 1) + (i % 2 ? 0.05 : 0);
    const faults = over.faults?.map((fault) => ({ ...fault, lit: since }));
    return flasher
      .step(scene({ ...over, ...(faults && { faults }) }), now, 1 / 4)
      .map((tick) => ({ ...tick, time: now + tick.delay }));
  });
};
const heard = (...east: readonly number[]) => listen({ faults: east.map(at) })[0]?.level;

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.5));
afterEach(() => void vi.restoreAllMocks());

it('ticks as the light comes on and tocks as it goes out, evenly, however the looks fall', () => {
  // It lights up at 0.3 s past each second.
  const ticks = listen({ faults: [at(5)] }, 40, 3.21, 0.3);
  expect(ticks).toHaveLength(21);
  ticks.forEach(({ time, take }, i) => {
    expect(time).toBeCloseTo(3.3 + i * HALF_BLINK, 6);
    expect(take).toBe(i % 2);
  });
  expect(2 * HALF_BLINK).toBe(1);
});

it('is heard only from close by, louder toward the middle and from its own side', () => {
  const [here, near, far] = [heard(0)!, heard(20)!, heard(40)!];
  expect(here.gain).toBeGreaterThan(2 * near.gain);
  expect(near.gain).toBeGreaterThan(2 * far.gain);
  expect(heard(60)).toBeUndefined();
  expect(heard(-20)!.pan).toBeLessThan(0);
  expect(near.pan).toBeGreaterThan(0);
  // From far up it is as faint as the rest of the street.
  expect(listen({ faults: [at(0)], zoom: 16 })[0]!.level.gain).toBeLessThan(0.5 * here.gain);
});

it('is one light, the nearest, however many blink', () => {
  expect(heard(40, 20, -30)).toEqual(heard(20));
  expect(listen({ faults: [at(5), at(6)] }, 8)).toHaveLength(listen({ faults: [at(5)] }, 8).length);
});

it('is silent once they work, and in a past year', () => {
  expect(listen({}, 8)).toEqual([]);
  expect(listen({ faults: [at(0)], past: true }, 8)).toEqual([]);
});
