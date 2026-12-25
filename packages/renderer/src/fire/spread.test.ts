import { describe, expect, it } from 'vitest';
import type { House } from './blaze';
import { fanOf, nextTo, SPREADS, warms, type Gale } from './spread';

const M = 1 / 111_000;
/** A house of 10 m by 8 m, so many m east and north. */
const houseAt = (east: number, north = 0): House => ({
  id: `osm:way/${east}/${north}`,
  at: [123 + (east * M) / Math.cos((13 * Math.PI) / 180), 13 + north * M],
  ring: [[-5, -4], [5, -4], [5, 4], [-5, 4]], // prettier-ignore
  area: 80,
  high: 4,
});
const wind = (strength: number, dir: Gale['dir'] = [1, 0]): Gale => ({ dir, strength });

describe('the houses next to a fire', () => {
  it('are those a few meters from its walls, each with the way there', () => {
    const next = nextTo(houseAt(0), [houseAt(0), houseAt(13), houseAt(0, 12), houseAt(24)]);
    expect(next.map(({ house }) => house.id)).toEqual(['osm:way/13/0', 'osm:way/0/12']);
    expect(next[0]!.gap).toBeCloseTo(3, 0);
    expect(next[1]!.gap).toBeCloseTo(4, 0);
    expect(next[0]!.way[0]).toBeCloseTo(1, 2);
    // North is up, and y runs south.
    expect(next[1]!.way[1]).toBeCloseTo(-1, 2);
  });
});

describe('how fast one of them warms up', () => {
  const [east] = nextTo(houseAt(0), [houseAt(13)]);
  const touching = { ...east!, gap: 0 };
  it('is by the wind: right downwind at once, upwind hardly, in still air only wall to wall', () => {
    expect(1 / warms(touching, 1, wind(1), 0)).toBeCloseTo(SPREADS.takes, 5);
    expect(warms(east!, 1, wind(1), 0)).toBeGreaterThan(warms(east!, 1, wind(0.7), 0));
    expect(warms(east!, 1, wind(1, [-1, 0]), 0)).toBe(0);
    expect(warms(east!, 1, undefined, 0)).toBe(0);
    expect(1 / warms(touching, 1, undefined, 0)).toBeGreaterThan(60);
  });
  it('is by how hard it burns there, and rain keeps it wet', () => {
    expect(warms(touching, 0, wind(1), 0)).toBe(0);
    expect(warms(touching, 0.5, wind(1), 0)).toBeCloseTo(0.5 / SPREADS.takes, 5);
    expect(warms(touching, 1, wind(1), 1)).toBeLessThan(0.25 / SPREADS.takes);
  });
  it('counts a calm day as still air', () => {
    expect([fanOf(undefined), fanOf(wind(0.25)), fanOf(wind(1)), fanOf(wind(1.5))]).toEqual([0, 0, 1, 1]); // prettier-ignore
  });
});
