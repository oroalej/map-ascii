import { describe, expect, it, vi } from 'vitest';
import { FILTER } from './config';
import { OvertakingMoods } from './overtaking-moods';
import type { Mover } from './simulate';
import { riderQueue, type Queued, type Street } from './testing/rider-queue';

const DT = 1 / 20;
/** Two rows of cars, or one where there is one lane, and riders who come up behind them. */
const standing = (lanes: number, riders: number): Queued[] => [
  ...Array.from({ length: 4 }, (_, n) => ({
    kind: 'car' as const,
    back: Math.floor(n / lanes) * 6,
    lane: ((n % lanes) + 0.5) / lanes,
  })),
  ...Array.from({ length: riders }, (_, n) => ({
    kind: 'motorcycle' as const,
    back: (4 / lanes) * 6 + 14 + n * 7,
    lane: 0.5 / lanes,
    v: 6,
    pace: 9,
  })),
];

/** Until so long after the light has turned green; whoever crosses the line then, in that order. */
function wait(street: Street, queue: readonly Queued[], after = 4) {
  const s = riderQueue(street, queue, 20);
  const riders = s.movers.filter(({ vehicle }) => vehicle === 'motorcycle');
  const over: Mover[] = [];
  let green = 0,
    before: number[] = [];
  while (green < after) {
    s.step(DT);
    expect(s.touching()).toBeUndefined();
    if (s.color() === 'red' && !green) before = riders.map((m) => s.back(m));
    else green += DT;
    for (const m of s.movers) if (green && s.back(m) < -4 && !over.includes(m)) over.push(m);
  }
  return { riders, over, before };
}

describe('riders at a red light', () => {
  it('slip between two rows to the front, two abreast, and are off first', () => {
    const front = vi.spyOn(OvertakingMoods.prototype, 'front');
    const { riders, over, before } = wait({ width: 8, oneway: true }, standing(2, 2));
    // Each of them, and a driver beside it, may have something to say about that.
    expect(new Set(front.mock.calls.map(([m]) => m))).toEqual(new Set(riders));
    for (const [, passed] of front.mock.calls) expect(passed?.vehicle).toBe('car');
    front.mockRestore();
    for (const back of before) {
      // Past the line and the noses of the cars, but not in the junction.
      expect(back).toBeLessThan(-1);
      expect(back).toBeGreaterThanOrEqual(-FILTER.front - 0.05);
    }
    expect(over.slice(0, 2)).toEqual(expect.arrayContaining(riders));
  });

  it('go along the curb where there is one lane each way, one behind the other', () => {
    const { riders, over, before } = wait({ width: 8 }, standing(1, 2));
    expect(before[0]).toBeLessThan(-1);
    // The next one is beside the first car, behind that rider.
    expect(before[1]).toBeGreaterThan(before[0]! + 2);
    expect(before[1]).toBeLessThan(4);
    expect(over[0]).toBe(riders[0]);
  });

  it.each([
    ['too late to change lanes', 9],
    ['once they have given up a change of lanes', 5],
  ])('go past a car that stands alone, %s', (_, v) => {
    const { before } = wait(
      { width: 8, oneway: true },
      [
        { kind: 'car', back: 0, lane: 0.75 },
        { kind: 'motorcycle', back: 22, lane: 0.75, v, pace: 10 },
      ],
      0.1,
    );
    expect(before[0]).toBeLessThan(-1);
  });

  it('are not waited for by whoever is beside them once they have their turn and cannot use it', () => {
    const s = riderQueue(
      { width: 8, oneway: true },
      [
        { kind: 'tricycle', back: 0, lane: 0.75, turn: 'right' },
        { kind: 'motorcycle', back: 20, lane: 0.75, v: 6, pace: 9, turn: 'right' },
      ],
      15,
      { width: 8 },
    );
    const [driver, rider] = s.movers as [Mover, Mover];
    while (s.color() === 'red') s.step(DT);
    expect(s.back(rider)).toBeLessThan(-1);
    // Whatever it is that keeps the rider there.
    rider.v = 0;
    rider.speed /= 1e6;
    const wait = (seconds: number) => {
      for (let t = 0; t < seconds; t += DT) s.step(DT);
    };
    wait(FILTER.stuck / 2);
    expect(s.back(driver)).toBeGreaterThan(-0.1);
    wait(8);
    expect(s.back(driver)).toBeLessThan(-6);
    expect(s.touching()).toBeUndefined();
  });

  it('wait in line where the street leaves them no room', () => {
    const { before } = wait({ width: 6 }, standing(1, 1), 0.1);
    expect(before[0]).toBeGreaterThan(20);
  });
});
