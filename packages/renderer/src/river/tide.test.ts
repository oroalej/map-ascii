import type { TideConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { RUNS } from '../wildlife/river';
import { CURRENT, Currents, reaching, speedOf, tidePhase } from './tide';

const CITY = [123.18, 13.62] as const;
const TIDE: TideConfig = {
  lag: 7,
  reach: { at: [...CITY], full: 4000, none: 7500 },
  river: { name: { en: 'River' }, view: { lat: 13.62, lng: 123.18, zoom: 19 } },
  source: 'Synthetic',
};
const HOUR = 3_600_000;
/** In the bay, high water came at 17:34 in Manila on this day (docs/cities/naga.md). */
const HIGH = Date.UTC(2026, 6, 13, 9, 34);

it('is high when it was in the bay, and twice in a lunar day', () => {
  const at = (hours: number) => tidePhase(new Date(HIGH + hours * HOUR), 123.2, 7);
  // Within an hour and a half of it, which is a turn in 12.42 hours.
  expect(Math.abs(at(0))).toBeLessThan((1.5 / 12.42) * 2 * Math.PI);
  expect(Math.cos(at(12.42) - at(0))).toBeGreaterThan(0.99);
  expect(Math.cos(at(6.21) - at(0))).toBeLessThan(-0.99);
  expect(at(1) - at(0)).toBeGreaterThan(0);
});

it('gets there in full near by, less farther up, and not to the uplands', () => {
  const up = (km: number) => reaching(TIDE, [CITY[0], CITY[1] + km / 111.32]);
  expect(up(0)).toBe(1);
  expect(up(3.9)).toBe(1);
  expect(up(5.75)).toBeCloseTo(0.5, 1);
  expect(up(8)).toBe(0);
});

describe('how fast a river runs', () => {
  const [flood, ebb, high] = [
    { height: 0, rate: 1 },
    { height: 0, rate: -1 },
    { height: 1, rate: 0 },
  ];
  it('is its usual speed without a tide, more in the wet months, and most after rain up there', () => {
    expect(speedOf({}, 0)).toBe(RUNS.river);
    expect(speedOf({ level: 1 }, 0)).toBeGreaterThan(speedOf({ level: -1 }, 0));
    expect(speedOf({ rush: 1 }, 0)).toBeCloseTo(4 * RUNS.river);
  });
  it('runs faster still with the city’s own rain in it, which no tide turns back', () => {
    expect(speedOf({ swell: 1 }, 0)).toBeGreaterThan(3 * RUNS.river);
    expect(speedOf({ rush: 1, swell: 1 }, 0)).toBeGreaterThan(speedOf({ rush: 1 }, 0));
    expect(speedOf({ swell: 1, tide: flood }, 1)).toBeGreaterThan(1);
  });
  it('turns round as the tide comes in, slows at high water and is fastest as it goes out', () => {
    for (const level of [-1, 0, 1]) {
      expect(speedOf({ level, tide: flood }, 1)).toBeLessThan(-0.1);
      expect(speedOf({ level, tide: flood }, 1)).toBeGreaterThanOrEqual(CURRENT.back);
      expect(speedOf({ level, tide: high }, 1)).toBeLessThan(speedOf({ level }, 1));
      expect(speedOf({ level, tide: ebb }, 1)).toBeGreaterThan(speedOf({ level }, 1));
    }
  });
  it('runs on down where the tide does not get to, and under the rain from the mountain', () => {
    expect(speedOf({ tide: flood }, 0)).toBe(RUNS.river);
    expect(speedOf({ rush: 1, tide: flood }, 1)).toBeGreaterThan(1);
  });
});

describe('the city’s currents', () => {
  const year = { river: 0 };
  /** As they are after so many seconds of the map's clock. */
  const after = (them: Currents, moment: Date, seconds: number, from = 0) => {
    for (let i = 1; i <= seconds * 10; i++) them.update({ clock: from + i / 10, moment, year });
  };
  const out = new Date(HIGH + 3.1 * HOUR);

  it('has no tide in a city without one', () => {
    const them = new Currents();
    after(them, out, 1);
    expect(them.tide).toBeUndefined();
    expect(them.at(CITY)).toBe(RUNS.river);
  });
  it('stands higher at high water than at low, and only where it gets to', () => {
    const [them, low] = [new Currents(TIDE), new Currents(TIDE)];
    after(them, new Date(HIGH), 1);
    after(low, new Date(HIGH + 6.21 * HOUR), 1);
    const [high, far] = [them.stands(CITY), them.stands([CITY[0], CITY[1] + 0.1])];
    expect(low.stands(CITY)).toBeLessThan(-0.35 * CURRENT.rises);
    expect(high).toBeGreaterThan(0.35 * CURRENT.rises);
    expect(high).toBeLessThanOrEqual(0.6 * CURRENT.rises);
    expect(far).toBeCloseTo(0);
    expect(new Currents().stands(CITY)).toBeCloseTo(0);
  });
  it('takes a while to come to another hour, and none with reduced motion', () => {
    const [them, still] = [new Currents(TIDE), new Currents(TIDE)];
    after(them, out, 1);
    still.update({ clock: 1, moment: out, year }, true);
    expect([them.tide, still.tide]).toEqual(['falling', 'falling']);
    const comesIn = new Date(+out + 6.21 * HOUR);
    after(them, comesIn, 1, 1);
    still.update({ clock: 2, moment: comesIn, year }, true);
    // Not all at once.
    expect(them.at(CITY)).toBeGreaterThan(still.at(CITY) + 0.2);
    after(them, comesIn, 32, 2);
    expect(them.at(CITY)).toBeCloseTo(still.at(CITY), 1);
    // Upstream of where it gets to, nothing of that is felt.
    expect(them.at([CITY[0], CITY[1] + 0.1])).toBe(RUNS.river);
  });
});
