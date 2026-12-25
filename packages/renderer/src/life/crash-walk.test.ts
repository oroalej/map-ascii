import { describe, expect, it } from 'vitest';
import type { Spot } from './crash-street';
import { walkRound, type Obstacle } from './crash-walk';

const car = (along: number, right = 2, turn = 0): Obstacle => ({
  ...{ along, right, turn },
  ...{ long: 4.4, wide: 1.8 },
});
/** How near a way comes to a vehicle at the least, m; less than nothing in it. */
function nearest(from: Spot, way: readonly Spot[], { along, right, turn, long, wide }: Obstacle) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  let least = Infinity;
  way.forEach((to, i) => {
    const a = way[i - 1] ?? from;
    for (let u = 0; u <= 1; u += 0.01) {
      const [x, y] = [a.along + (to.along - a.along) * u - along, a.right + (to.right - a.right) * u - right]; // prettier-ignore
      const [ahead, aside] = [Math.abs(x * c + y * s) - long / 2, Math.abs(y * c - x * s) - wide / 2]; // prettier-ignore
      least = Math.min(
        least,
        Math.max(ahead, aside) < 0 ? Math.max(ahead, aside) : Math.hypot(Math.max(0, ahead), Math.max(0, aside)), // prettier-ignore
      );
    }
  });
  return least;
}
const longOf = (from: Spot, way: readonly Spot[]) =>
  way.reduce((sum, to, i) => {
    const a = way[i - 1] ?? from;
    return sum + Math.hypot(to.along - a.along, to.right - a.right);
  }, 0);
/** Left of here the others drive. */
const EDGE = 0.4;

describe('the way on foot round what stands there', () => {
  it('is straight where nothing is in between', () => {
    const [from, to] = [
      { along: -4, right: 0.6 },
      { along: 4, right: 0.6 },
    ];
    expect(walkRound(from, to, [], EDGE)).toEqual([to]);
    expect(walkRound(from, to, [car(0)], EDGE)).toEqual([to]);
  });

  it.each([
    ['across the hood', { along: 0, right: 0.7 }, { along: 1.4, right: 4 }, [car(0)]],
    ['from end to end', { along: -4, right: 2 }, { along: 4, right: 2.2 }, [car(0)]],
    ['past one that stands askew', { along: -4, right: 2.4 }, { along: 3, right: 1 }, [car(0, 2, Math.PI - 0.3)]], // prettier-ignore
    ['past two that touch', { along: -3, right: 0.7 }, { along: 2.2, right: 4 }, [car(-2.2), car(2.2)]], // prettier-ignore
  ])('leads round a vehicle: %s', (_, from, to, all) => {
    const way = walkRound(from, to, all, EDGE);
    expect(way.at(-1)).toEqual(to);
    expect(way.length).toBeGreaterThan(1);
    for (const one of all) expect(nearest(from, way, one)).toBeGreaterThan(0.2);
    expect(longOf(from, way)).toBeLessThan(longOf(from, [to]) + 7);
  });

  it('is on the side of the curb rather than among those who drive by, though that is farther', () => {
    const [from, to] = [
      { along: -4, right: 1.9 },
      { along: 4, right: 1.9 },
    ];
    const way = walkRound(from, to, [car(0)], EDGE + 1);
    expect(Math.min(...way.map(({ right }) => right))).toBeGreaterThan(1.8);
    // Without any traffic it is the shorter one.
    const free = walkRound(from, to, [car(0)], -10);
    expect(Math.max(...free.map(({ right }) => right))).toBeLessThan(2);
  });

  it('begins and ends right beside a vehicle, as at its door', () => {
    const [left, right] = [
      { along: 0.35, right: 2 - 0.9 - 0.32 },
      { along: 0.35, right: 2 + 0.9 + 0.32 },
    ];
    for (const [from, to] of [
      [left, right],
      [right, left],
    ] as const) {
      const way = walkRound(from, to, [car(0)], EDGE);
      expect(way.at(-1)).toEqual(to);
      expect(nearest(from, way, car(0))).toBeGreaterThan(0.2);
    }
  });

  it('is straight on where there is no other', () => {
    const to = { along: 0, right: 2 };
    expect(walkRound({ along: -5, right: 2 }, to, [car(0)], EDGE)).toEqual([to]);
  });
});
