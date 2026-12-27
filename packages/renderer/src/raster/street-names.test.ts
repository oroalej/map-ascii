import { describe, expect, it } from 'vitest';
import { streetRuns } from './street-names';

const line = (...points: [number, number][]) => points.map(([x, y]) => ({ x, y }));

describe("a street's run for its name", () => {
  it('goes on over the lines that the map cuts a street into, whichever way each runs', () => {
    const runs = streetRuns(
      [line([0, 0], [100, 2]), line([240, 0], [100, 2]), line([240, 0], [400, 1])],
      5,
    );
    for (const run of runs) {
      const ends = [run!.from, run!.to].sort((a, b) => a.x - b.x);
      expect(ends).toEqual(line([0, 0], [400, 1]));
    }
    expect(runs.map((run) => Math.round(run!.mid.x))).toEqual([50, 170, 320]);
  });

  it('stops where the street bends more than a name may lie off it', () => {
    const [run] = streetRuns([line([0, 0], [100, 3], [200, 0], [200, 90])], 5);
    expect([run!.from, run!.to]).toEqual(line([0, 0], [200, 0]));
    expect(run!.angle).toBeCloseTo(0);
    const [short] = streetRuns([line([0, 0], [100, 30], [200, 0])], 5);
    expect(Math.hypot(short!.to.x - short!.from.x, short!.to.y - short!.from.y)).toBeLessThan(110);
  });

  it('takes the line straight on at a fork, and none round a sharp corner', () => {
    const at = streetRuns(
      [line([0, 0], [100, 0]), line([100, 0], [150, 60]), line([100, 0], [180, 4])],
      5,
    );
    expect(at[0]!.to).toEqual({ x: 180, y: 4 });
    const corner = streetRuns([line([0, 0], [100, 0]), line([100, 0], [100, 80])], 500);
    expect(corner[0]!.to).toEqual({ x: 100, y: 0 });
  });

  it('ends on a ring of lines, and has none for a line without length', () => {
    const ring = streetRuns(
      [line([0, 0], [50, 40], [100, 0]), line([100, 0], [50, -40], [0, 0])],
      5,
    );
    expect(ring.every(Boolean)).toBe(true);
    expect(streetRuns([line([1, 1], [1, 1]), []], 5)).toEqual([undefined, undefined]);
  });
});
