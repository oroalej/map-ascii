import { METERS_PER_DEGREE } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { DUST, dustAt, dustLeft, dustSeason, stepDust, stepWashed, type Washed } from './dust';
import type { YearNow } from './year';

const year = (dry: number): YearNow => ({ dry, river: 0, kinds: [] });

describe('dust', () => {
  it('comes with the dry months, and is never more than all of it', () => {
    expect([0, 0.15, 0.3, 0.6].map((dry) => dustSeason(year(dry)))).toEqual([0, 0.5, 1, 1]);
  });

  it('is there when the map opens, unless it rains', () => {
    expect(stepDust(undefined, 0, 0)).toBe(1);
    expect(stepDust(undefined, 1, 0)).toBe(0);
  });

  it('is washed off by a full rain in its time, by a steady one later, and settles slowly again', () => {
    const after = (from: number, rain: number, seconds: number) => {
      let dust = from;
      for (let t = 0; t < seconds; t += 0.1) dust = stepDust(dust, rain, 0.1);
      return dust;
    };
    expect(after(1, 1, DUST.washes / 2)).toBeCloseTo(0.5, 1);
    expect(after(1, 1, DUST.washes + 1)).toBe(0);
    expect(after(1, 0.5, DUST.washes)).toBeCloseTo(0.5, 1);
    expect(after(0, 0, DUST.settles / 2)).toBeCloseTo(0.5, 1);
    expect(after(0, 0, DUST.settles + 1)).toBe(1);
    // A drizzle only keeps more of it from settling, and the first few drops do nothing yet.
    expect(after(0.5, 0.2, 60)).toBe(0.5);
    expect(after(0.5, 0.05, 1)).toBeGreaterThan(0.5);
  });

  it('lies on all that stands close to the road, and on nothing far from it', () => {
    const [close, far] = DUST.reach;
    expect([-1, 0, close].map(dustAt)).toEqual([1, 1, 1]);
    expect(dustAt((close + far) / 2)).toBeCloseTo(0.5);
    expect([far, 100].map(dustAt)).toEqual([0, 0]);
  });
});

describe('a visitor’s little cloud', () => {
  const at = [123.2, 13.6] as const;
  const burst = (rain: number, wet: number, id = 1) => ({ id, at, radiusM: 10, rain, wet });
  const rained = (seconds: number, from: readonly Washed[] = []) => {
    let washed = from;
    for (let t = 0; t < seconds - 0.05; t += 0.1) washed = stepWashed(washed, [burst(1, 1)], 0.1);
    return washed;
  };

  it('costs nothing while there is none', () => {
    const none = stepWashed([], [], 1);
    expect(none).toEqual([]);
    expect(stepWashed(none, [], 1)).toBe(none);
  });

  it('washes what is under it, all the way after a while', () => {
    expect(rained(DUST.bursts / 2)[0]!.clean).toBeCloseTo(0.5);
    const [place] = rained(3 * DUST.bursts);
    expect(place).toMatchObject({ id: 1, at, radiusM: 10, clean: 1, wet: 1 });
  });

  it('leaves it clean long after it has dried, until the dust is back', () => {
    const drying = stepWashed(rained(DUST.bursts + 1), [burst(0, 0.5)], 10);
    expect(drying[0]).toMatchObject({ clean: 1, wet: 0.5 });
    const dry = stepWashed(drying, [], DUST.settles / 2);
    expect(dry[0]!.wet).toBe(0);
    expect(dry[0]!.clean).toBeCloseTo(0.5);
    expect(stepWashed(dry, [], DUST.settles)).toEqual([]);
  });

  it('takes ground that is only still wet from one for no place of its own', () => {
    const washed = stepWashed(rained(1), [burst(0, 1, 2)], 0.1);
    expect(washed.map(({ id }) => id)).toEqual([1]);
  });

  it('knows of the last few such places only, and lets the others go bit by bit', () => {
    let washed: readonly Washed[] = [];
    for (let id = 1; id < 12; id++) washed = stepWashed(washed, [burst(1, 1, id)], 9);
    expect(washed.length).toBeLessThanOrEqual(DUST.washed);
    expect(washed.at(-1)!.id).toBe(11);
    washed = [];
    for (let id = 1; id <= DUST.keeps + 1; id++)
      washed = stepWashed(washed, [burst(1, 1, id)], 9.5);
    // One too many: it goes, but not at once.
    let first = washed.length > DUST.keeps ? washed[0]!.clean : 0;
    for (let t = 0; t < DUST.fades; t += 0.1) {
      washed = stepWashed(washed, [], 0.1);
      const now = washed.length > DUST.keeps ? washed[0]!.clean : 0;
      expect(first - now).toBeLessThan(0.1);
      first = now;
    }
    expect(washed).toHaveLength(DUST.keeps);
  });

  it('washes less towards its rim', () => {
    const washed = rained(DUST.bursts + 1);
    const left = (meters: number) => dustLeft(washed, [at[0], at[1] + meters / METERS_PER_DEGREE]);
    expect(left(0)).toBeCloseTo(0);
    expect(left(9)).toBeGreaterThan(0.3);
    expect(left(9)).toBeLessThan(1);
    expect(left(11)).toBe(1);
    expect(dustLeft([], at)).toBe(1);
  });
});
