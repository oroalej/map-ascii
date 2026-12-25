import { describe, expect, it } from 'vitest';
import { FLOOD, floodGlsl, leaves, stoodAt } from './flood';
import { MIRE, mireAt, mireGlsl, muddyAt, stepMire, type Mire } from './mire';

const later = (was: Mire | undefined, level: number, seconds: number, rain = 0) => {
  let mire = was;
  for (let i = 0; i < seconds; i++) mire = stepMire(mire, level, rain, 1);
  return mire;
};

describe('how high the water stood', () => {
  it('goes with the water as it rises, and is kept as that goes down', () => {
    expect(stepMire(undefined, 0, 1, 1)).toBeUndefined();
    const risen = stepMire(stepMire(undefined, 0.3, 1, 1), 0.5, 1, 1);
    expect(risen).toEqual({ peak: 0.5, age: 0 });
    expect(stepMire(risen, 0.5, 1, 1)).toBe(risen);
    expect(stepMire(risen, 0.4, 0, 2)).toEqual({ peak: 0.5, age: 2 });
    expect(stepMire({ peak: 0.5, age: 60 }, 0.5, 1, 1)).toEqual({ peak: 0.5, age: 0 });
  });
  it('is forgotten once all of it has dried, and nothing of its litter is left either', () => {
    const full = { peak: 1, age: 0 };
    expect(later(full, 0, FLOOD.drain + MIRE.lasts - 5)).toBeDefined();
    expect(later(full, 0, FLOOD.drain + MIRE.lasts + 5)).toBeUndefined();
    // Where it was not as high the mud goes sooner, and the litter last.
    const low = { peak: 0.25, age: 0 };
    expect(mireAt(1, later(low, 0, 0.25 * FLOOD.drain + MIRE.lasts + 5))).toBeLessThanOrEqual(0);
    expect(later(low, 0, MIRE.litter - 5)).toBeDefined();
    expect(later(low, 0, MIRE.litter + 50)).toBeUndefined();
  });
  it('is washed off by new rain, within two minutes', () => {
    expect(later({ peak: 1, age: FLOOD.drain }, 0, 100, 1)).toBeUndefined();
    // Water that has not gone down yet stands where it did.
    expect(later({ peak: 1, age: 400 }, 0.3, 60, 1)).toEqual({ peak: 0.3, age: 0 });
  });
});

describe('the mud there', () => {
  const at = (age: number): Mire => ({ peak: 1, age });
  it('lies only where water stood, thickest where that was deepest', () => {
    expect(mireAt(0.2, undefined)).toBe(0);
    expect(mireAt(0, at(100))).toBe(0);
    expect(mireAt(-0.1, at(100))).toBe(0);
    const [thin, more, most] = [0.01, 0.12, 0.5].map((deep) => mireAt(deep, at(0)));
    expect(thin).toBeGreaterThan(0.5);
    expect(more).toBeGreaterThan(thin!);
    expect(most).toBe(1);
  });
  it('dries from when the water has left it, first at the edge and last in the hollows', () => {
    const gone = (deep: number) => {
      let age = 0;
      while (mireAt(deep, at(age)) > 0) age++;
      return age;
    };
    expect(gone(0.01)).toBeLessThan(FLOOD.drain + 10);
    expect(gone(0.15)).toBeGreaterThan(gone(0.05));
    // It is gone in seven to eight minutes after the water.
    expect(gone(0.6) - FLOOD.drain).toBeGreaterThan(400);
    expect(gone(0.6) - FLOOD.drain).toBeLessThanOrEqual(MIRE.lasts + 1);
  });
  it('is told of a place where enough of it lies, beside the streets later and for less long', () => {
    const lowland = [{ at: [0, 0], radius: 200 }] as const;
    const places = Array.from({ length: 200 }, (_, i) => [(i % 20) * 30 - 300, Math.floor(i / 20) * 30 - 150] as const); // prettier-ignore
    const muddy = (age: number, beside: boolean) =>
      places.filter((place) => muddyAt(place, beside, at(age), lowland));
    const [street, verge] = [muddy(0, false), muddy(0, true)];
    expect(street.length).toBeGreaterThan(verge.length);
    expect(verge.length).toBeGreaterThan(5);
    for (const place of verge) expect(stoodAt(place, 1, lowland)).toBeGreaterThan(FLOOD.kerb);
    expect(muddy(FLOOD.drain + 200, false).length).toBeGreaterThan(muddy(FLOOD.drain + 200, true).length); // prettier-ignore
    expect(muddy(FLOOD.drain + MIRE.lasts, false)).toEqual([]);
  });
  it('is what the shaders are told', () => {
    // Its twin asks for the same two numbers, and is made of the same ones.
    expect(floodGlsl).toContain('uniform vec2 u_mire;');
    const [thin, one, deep, lasts] = /mix\(([\d.]+), ([\d.]+), min\(1\.0, stood \/ ([\d.]+)\)\) - bare \/ ([\d.]+)/.exec(mireGlsl)!.slice(1).map(Number); // prettier-ignore
    const [drain] = /u_mire\.y - ([\d.]+) \* \(u_mire\.x - leaves\(stood, u_mire\.x\)\)/.exec(mireGlsl)!.slice(1).map(Number); // prettier-ignore
    for (const [stood, age] of [
      [0.03, 20],
      [0.2, 240],
      [0.45, 500],
    ] as const) {
      const bare = Math.max(0, age - drain! * (1 - leaves(stood, 1)));
      const twin = thin! + (one! - thin!) * Math.min(1, stood / deep!) - bare / lasts!;
      expect(mireAt(stood, at(age))).toBeCloseTo(twin, 3);
    }
  });
});
