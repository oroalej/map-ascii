import type { ClimateConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { windFrom } from '../glyphs/select';
import {
  prevailingWind,
  rainFor,
  stillWind,
  WIND_PRESETS,
  WIND_VARIATION,
  windAt,
  windStrength,
} from './wind';
import type { Shower } from './showers';

const climate: ClimateConfig = {
  wind: [
    { months: [11, 12, 1, 2, 3], from: 45, strength: 'breeze' },
    { months: [6, 7, 8, 9], from: 225, strength: 'gusty' },
  ],
  default: { from: 90, strength: 'calm' },
  source: 'test',
};

describe('prevailingWind', () => {
  it("follows the season's wind", () => {
    expect(prevailingWind('live', climate, 1)).toEqual({ from: 45, strength: 'breeze' });
    expect(prevailingWind('live', climate, 7)).toEqual({ from: 225, strength: 'gusty' });
    expect(prevailingWind('live', climate, 5)).toEqual({ from: 90, strength: 'calm' });
  });

  it("keeps the season's direction when the visitor picks a strength", () => {
    expect(prevailingWind('storm', climate, 7)).toEqual({ from: 225, strength: 'storm' });
  });

  it('blows a breeze from the east without a climate', () => {
    expect(prevailingWind('live', undefined, 7)).toEqual({ from: 90, strength: 'breeze' });
  });
});

describe('windAt', () => {
  const base = { from: 45, strength: 'breeze' } as const;

  it('veers around the prevailing direction and breathes around its strength', () => {
    const froms = new Set<number>();
    for (let t = 0; t < 600; t += 7) {
      const wind = windAt(t, base);
      expect(Math.abs(wind.from - 45)).toBeLessThanOrEqual(WIND_VARIATION.veer);
      const s = wind.strength / WIND_PRESETS.breeze;
      expect(s).toBeGreaterThanOrEqual(1 - WIND_VARIATION.breathe);
      expect(s).toBeLessThanOrEqual(1 + WIND_VARIATION.breathe);
      expect(Math.hypot(...wind.dir)).toBeCloseTo(1);
      froms.add(Math.round(wind.from));
    }
    expect(froms.size).toBeGreaterThan(5);
  });

  it('changes smoothly', () => {
    for (let t = 0; t < 300; t += 1) {
      expect(Math.abs(windAt(t + 0.1, base).from - windAt(t, base).from)).toBeLessThan(0.5);
    }
  });

  it('stills the wind for reduced motion, keeping its direction', () => {
    expect(stillWind(base).strength).toBe(0);
    expect(stillWind(base).dir).toEqual(windFrom(45));
  });
});

describe('a passing shower', () => {
  const passing: Shower = { rain: 0.9, clouds: 1, front: 0, kind: 'downpour' };

  it('stirs still air to a breeze, comes in on one gust, and never blows a storm', () => {
    const calm = { from: 45, strength: 'calm' } as const;
    expect(windStrength(calm, passing)).toBe(WIND_PRESETS.breeze);
    expect(windStrength(calm, { ...passing, front: 1 })).toBe(WIND_PRESETS.gusty);
    expect(windStrength(calm, { ...passing, clouds: 0 })).toBe(WIND_PRESETS.calm);
    expect(windStrength({ from: 45, strength: 'gusty' }, passing)).toBe(WIND_PRESETS.gusty);
    // The air under a drizzle hardly moves.
    expect(windStrength(calm, { ...passing, kind: 'drizzle' })).toBeLessThan(0.3);
    expect(windAt(40, calm, passing).strength).toBeGreaterThan(windAt(40, calm).strength);
    expect(windAt(40, calm, passing).dir).toEqual(windAt(40, calm).dir);
  });

  it('rains as hard as it does, less than a storm, and not with reduced motion', () => {
    const breeze = { from: 45, strength: 'breeze' } as const;
    expect(rainFor(breeze, false, passing)).toBe(0.9);
    expect(rainFor(breeze, false, { ...passing, rain: 0 })).toBe(0);
    expect(rainFor(breeze, true, passing)).toBe(0);
    expect(rainFor({ from: 45, strength: 'storm' }, false, passing)).toBe(1);
    expect(rainFor({ from: 45, strength: 'storm' }, false)).toBe(1);
    expect(rainFor({ from: 45, strength: 'gusty' }, false)).toBe(0);
    expect(rainFor({ from: 45, strength: 'storm' }, true)).toBe(0);
  });
});
