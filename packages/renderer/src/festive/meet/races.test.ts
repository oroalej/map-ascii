import { describe, expect, it } from 'vitest';
import { laneOut, outOf, ovalOf } from '../../gatherings/oval';
import { COOL, courseOf, finishOf, passing, placeOf, raceAt, READY, runnersOf, winnerOf, type Race, type RaceKind, type Runner } from './races'; // prettier-ignore

const oval = ovalOf({ center: [0, 0], bearing: 0, length_m: 173, width_m: 86.4, lanes: 8, lane_m: 1.22 }); // prettier-ignore
const LANES = 8;
const all = (race: Race, lanes = LANES) => {
  const out: Runner[] = [];
  runnersOf(oval, -1, race, lanes, (runner) => out.push({ ...runner }));
  return out;
};
const race = (kind: RaceKind, time: number, lasts = 60): Race => ({ kind, n: 3, time, lasts });
/** How far each has come, by their lane, at a moment. */
const gone = (kind: RaceKind, time: number) =>
  new Map(all(race(kind, time)).filter(({ does }) => does === 'runs').map(({ lane, gone: d }) => [lane, d])); // prettier-ignore

describe('races', () => {
  it('follow each other without end, each with time to line up and to leave', () => {
    const seen = new Map<number, Race[]>();
    for (let at = 0; at < 500; at += 0.5) {
      const now = raceAt(at);
      seen.set(now.n, [...(seen.get(now.n) ?? []), now]);
    }
    const races = [...seen.values()];
    expect(races.slice(0, 5).map(([first]) => first!.kind)).toEqual(['sprint', 'lap', 'sprint', 'relay', 'sprint']); // prettier-ignore
    expect([...seen.keys()]).toEqual(races.map((_, i) => i));
    for (const [first, ...rest] of races.slice(1, -1)) {
      expect(first!.time).toBeLessThan(0.5 - READY);
      const slowest = Math.max(...Array.from({ length: LANES }, (_, i) => finishOf(first!, i, LANES))); // prettier-ignore
      expect(rest.at(-1)!.time).toBeGreaterThan(slowest + COOL - 1);
    }
    // One sees the first of them soon.
    expect(raceAt(0).time).toBeGreaterThan(-5);
  });

  it.each(['sprint', 'lap', 'relay'] as const)('a %s goes on ahead, and the winner is first', (kind) => {
    let last = gone(kind, 0);
    for (let time = 0.5; time < 60; time += 0.5) {
      const now = gone(kind, time);
      expect(now.size).toBe(LANES);
      for (const [lane, d] of now) expect(d).toBeGreaterThanOrEqual(last.get(lane)!);
      last = now;
    }
    expect(new Set(last.values()).size).toBeGreaterThan(4);
    const first = winnerOf(3, LANES);
    expect(finishOf(race(kind, 0), first, LANES)).toBe(60);
    expect(last.get(first)).toBeCloseTo(Math.max(...last.values()));
    expect(last.get(first)! / courseOf(oval, kind)).toBeGreaterThan(0.97);
    const places = Array.from({ length: LANES }, (_, lane) => placeOf(3, lane, LANES));
    expect([...places].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  }); // prettier-ignore

  it('keep everybody who runs in a lane, and nobody jumps from one moment to the next', () => {
    const where = new Map<string, Runner>();
    for (let time = -READY; time < 60 * 1.1 + COOL; time += 0.25) {
      const count = new Map<number, number>();
      for (const runner of all(race('lap', time))) {
        const nth = count.get(runner.lane) ?? 0;
        count.set(runner.lane, nth + 1);
        const key = `${runner.lane}/${nth}`;
        const was = where.get(key);
        if (was) expect(Math.hypot(runner.x - was.x, runner.y - was.y)).toBeLessThan(3.2);
        where.set(key, runner);
        if (runner.does === 'runs')
          expect(outOf(oval, runner.x, runner.y)).toBeCloseTo(laneOut(oval, runner.lane), 5);
      }
    }
    // They have left it by the end.
    expect(all(race('lap', 60 * 1.1 + COOL))).toHaveLength(0);
  });

  it('a relay is run by four, one after another', () => {
    const lane = winnerOf(3, LANES);
    const runs = [4, 18, 34, 55].map((time) => all(race('relay', time)).filter((r) => r.lane === lane && r.does === 'runs')); // prettier-ignore
    for (const now of runs) expect(now).toHaveLength(1);
    // Whoever still has to run waits where their part of it begins.
    const waits = all(race('relay', 4)).filter((r) => r.lane === lane && r.does === 'waits');
    const long = courseOf(oval, 'relay');
    expect(waits.map(({ gone: d }) => d / long)).toEqual([0.25, 0.5, 0.75]);
  });

  it('tells when the first runs past the stand', () => {
    expect(passing(oval, -1, race('lap', -2), LANES)).toBeUndefined();
    expect(passing(oval, -1, race('lap', 20), LANES)).toBeUndefined();
    const late = [50, 56, 59.5].map((time) => passing(oval, -1, race('lap', time), LANES)!);
    expect(late[0]).toBeLessThan(late[1]!);
    expect(late[2]).toBeCloseTo(oval.half, -1);
    expect(passing(oval, 1, race('lap', 59.5), LANES)).toBeCloseTo(-late[2]!);
  });
});
