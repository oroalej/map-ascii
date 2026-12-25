import { expect, it } from 'vitest';
import { SWELL, swellAt, swellSize } from './swell';

const at = (aside: number, since: number, { room = 100, speed = 3, length = 4 } = {}) =>
  swellAt({ aside, room, since, speed, length });
/** How far aside the waves are highest. */
const crestOf = (since: number, speed = 3) => {
  let [best, high] = [0, 0];
  for (let aside = 0; aside < 90; aside += 0.1) {
    const { out } = at(aside, since, { speed });
    if (out > high) [best, high] = [aside, out];
  }
  return best;
};

it('opens at the angle of every wake, wide or narrow, and goes on after the boat has passed', () => {
  // 19.5 degrees to either side: as far aside as a third of the way behind, or a little more.
  expect(Math.atan(SWELL.cusp) * (180 / Math.PI)).toBeCloseTo(19.47, 1);
  for (const speed of [1, 2, 4])
    for (const since of [4, 8, 20])
      expect(crestOf(since, speed)).toBeCloseTo(speed * since * SWELL.cusp, 0);
});

it('has nothing ahead of its front, a few crests behind it, and dies down on its way', () => {
  const front = 3 * 12 * SWELL.cusp;
  expect(at(front + 6, 12).out).toBeLessThan(0.01);
  expect(at(front - 12, 12).out).toBeLessThan(0.01);
  expect(at(front - 4, 12).out).toBeGreaterThan(0.2);
  const highest = [2, 6, 12, 24, 48].map((since) => at(crestOf(since), since).out);
  expect(highest).toEqual([...highest].sort((a, b) => b - a));
  expect(highest[2]).toBeGreaterThan(0.45);
  expect(highest[4]).toBeLessThan(0.15);
});

it('stands still beside the boat, and runs over the water', () => {
  // Three seconds later the same crest is as much further on as the boat is, and nowhere else.
  const { outTurn } = at(2, 5);
  expect(at(2, 5 + 3).outTurn - outTurn).toBeCloseTo((-3 * 3 * SWELL.along) / 4, 6);
  // A crest that has come so far aside had to start as much earlier.
  expect(at(2 + 4 / SWELL.aside, 5).outTurn - outTurn).toBeCloseTo(1, 6);
});

it('comes back from the bank, lower than it went there', () => {
  const room = 12;
  const lands = room / SWELL.cusp / 3;
  const there = at(room, lands, { room });
  expect(there.back).toBeCloseTo(there.out * SWELL.back, 6);
  expect(there.backTurn).toBeCloseTo(there.outTurn, 6);
  // 4 m from the bank again, on its way back.
  const later = (room + 4) / SWELL.cusp / 3;
  const { out, back } = at(room - 4, later, { room });
  expect(back).toBeGreaterThan(0.1);
  expect(out).toBeLessThan(back);
});

it('is higher behind a faster boat, and there is none behind one that hardly moves', () => {
  expect(swellSize(0.3)).toBe(0);
  const sizes = [0.6, 1, 2, 3].map(swellSize);
  expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  expect(sizes[0]).toBeGreaterThan(0.3);
  expect(swellSize(9)).toBe(1);
});
