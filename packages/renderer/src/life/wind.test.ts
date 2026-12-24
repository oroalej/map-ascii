import type { ClimateConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { windFrom } from '../glyphs/select';
import {
  prevailingWind,
  RAIN,
  rainDrop,
  rainFor,
  rainGlyphIndex,
  stillWind,
  WIND_PRESETS,
  WIND_VARIATION,
  WIND_MANNER,
  WIND_TURN,
  windAt,
  windStrength,
  windVane,
} from './wind';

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

  it('blows in its season’s manner, unless the visitor picks a strength', () => {
    const steady: ClimateConfig = {
      ...climate,
      wind: [{ months: [1], from: 45, strength: 'breeze', manner: 'steady', cool: true }],
    };
    const own = { from: 45, strength: 'breeze', manner: 'steady' };
    expect(prevailingWind('live', steady, 1)).toEqual(own);
    expect(prevailingWind('gusty', steady, 1)).toEqual({ from: 45, strength: 'gusty' });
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

describe('the manner of a season', () => {
  const blown = (manner: 'steady' | 'squally') => {
    const winds = Array.from({ length: 3600 }, (_, t) =>
      windAt(t, { from: 45, strength: 'breeze', manner }),
    );
    const by = winds.map(({ strength }) => strength / WIND_PRESETS.breeze);
    return { off: Math.max(...winds.map(({ from }) => Math.abs(from - 45))), by };
  };
  const mean = (of: number[]) => of.reduce((sum, one) => sum + one, 0) / of.length;

  it('is steady from one side, with a swell now and then', () => {
    const { off, by } = blown('steady');
    expect(off).toBeLessThanOrEqual(WIND_MANNER.steady.veer);
    expect(Math.min(...by)).toBeGreaterThan(0.9);
    expect(Math.max(...by)).toBeGreaterThan(1.25);
    expect(mean(by)).toBeGreaterThan(1);
  });

  it('is squally about its side: lulls, and bursts out of them that soon pass', () => {
    const { off, by } = blown('squally');
    expect(off).toBeGreaterThan(25);
    expect(by.filter((one) => one < 0.45).length).toBeGreaterThan(by.length / 4);
    const bursts = by.filter((one, t) => one > 1.3 && by[t - 1]! <= 1.3).length;
    expect(bursts / 60).toBeGreaterThan(1);
    // It blows less than the steady one, all in all.
    expect(mean(by)).toBeLessThan(mean(blown('steady').by));
  });

  it('never blows harder than there is room for in what is drawn', () => {
    const most = WIND_PRESETS.storm * (1 + WIND_VARIATION.breathe);
    for (let t = 0; t < 900; t++)
      expect(
        windAt(t, { from: 45, strength: 'storm', manner: 'squally' }).strength,
      ).toBeLessThanOrEqual(most);
  });
});

describe('a wind that goes to another side', () => {
  const [amihan, habagat] = [
    { from: 45, strength: 'breeze' },
    { from: 225, strength: 'breeze' },
  ] as const;

  it('dies down where it was and comes up from there', () => {
    const vane = windVane();
    expect(vane(amihan, 0)).toEqual({ base: amihan, share: 1 });
    expect(vane(amihan, 50)).toEqual({ base: amihan, share: 1 });
    expect(vane(habagat, 100)).toEqual({ base: amihan, share: 1 });
    let last = 1;
    for (let t = 0; t <= WIND_TURN; t += 0.1) {
      const { base, share } = vane(habagat, 100 + t);
      expect(base).toBe(t < WIND_TURN / 2 ? amihan : habagat);
      expect(Math.abs(share - last)).toBeLessThan(0.1);
      last = share;
    }
    expect(vane(habagat, 101 + WIND_TURN)).toEqual({ base: habagat, share: 1 });
  });

  it('goes back from where it has come to, without a jump', () => {
    for (const back of [0.2, 0.4, 0.6, 0.9]) {
      const vane = windVane();
      vane(amihan, 0);
      vane(habagat, 10);
      const at = 10 + back * WIND_TURN;
      const before = vane(habagat, at);
      const after = vane(amihan, at + 0.01);
      expect(after.share).toBeCloseTo(before.share, 1);
      expect(after.base).toEqual(before.base);
      expect(vane(amihan, at + WIND_TURN + 1)).toEqual({ base: amihan, share: 1 });
    }
  });

  it('is as strong as is asked at once where its side stays', () => {
    const vane = windVane();
    vane(amihan, 0);
    const gusty = { from: 45, strength: 'gusty' } as const;
    expect(vane(gusty, 1)).toEqual({ base: gusty, share: 1 });
  });
});

describe('a passing shower', () => {
  const passing = { rain: 0.8, clouds: 1, front: 0 };

  it('stirs still air to a breeze, comes in on one gust, and never blows a storm', () => {
    const calm = { from: 45, strength: 'calm' } as const;
    expect(windStrength(calm, passing)).toBe(WIND_PRESETS.breeze);
    expect(windStrength(calm, { ...passing, front: 1 })).toBe(WIND_PRESETS.gusty);
    expect(windStrength(calm, { ...passing, clouds: 0 })).toBe(WIND_PRESETS.calm);
    expect(windStrength({ from: 45, strength: 'gusty' }, passing)).toBe(WIND_PRESETS.gusty);
    expect(windAt(40, calm, passing).strength).toBeGreaterThan(windAt(40, calm).strength);
    expect(windAt(40, calm, passing).dir).toEqual(windAt(40, calm).dir);
  });

  it('rains as hard as it does, less than a storm, and not with reduced motion', () => {
    const breeze = { from: 45, strength: 'breeze' } as const;
    expect(rainFor(breeze, false, passing)).toBe(0.8);
    expect(rainFor(breeze, false, { ...passing, rain: 0 })).toBe(0);
    expect(rainFor(breeze, true, passing)).toBe(0);
    expect(rainFor({ from: 45, strength: 'storm' }, false, passing)).toBe(1);
  });
});

describe('rain', () => {
  const cells = Array.from({ length: 64 * 64 }, (_, i) => [i % 64, 1_000_000 + Math.floor(i / 64)]);

  it('falls in a storm, and never with reduced motion', () => {
    expect(rainFor({ from: 45, strength: 'storm' }, false)).toBe(1);
    expect(rainFor({ from: 45, strength: 'gusty' }, false)).toBe(0);
    expect(rainFor({ from: 45, strength: 'storm' }, true)).toBe(0);
    for (const [x, y] of cells.slice(0, 200)) expect(rainDrop(x!, y!, 3, 0)).toBe(false);
  });

  it('covers a sparse share of the cells, and moves down as it falls', () => {
    const at = (t: number) => cells.filter(([x, y]) => rainDrop(x!, y!, t, 1));
    const share = at(4).length / cells.length;
    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.15);
    // A drop one moment is `speed × dt` rows lower a moment later.
    const dt = 1 / RAIN.speed;
    for (const [x, y] of at(4).slice(0, 50)) expect(rainDrop(x!, y! + 1, 4 + dt, 1)).toBe(true);
  });

  it('slants its glyph with the wind', () => {
    expect(rainGlyphIndex(windFrom(270))).toBe(1); // blowing east: \
    expect(rainGlyphIndex(windFrom(90))).toBe(2); // blowing west: /
    expect(rainGlyphIndex(windFrom(0))).toBe(0); // straight down: |
  });
});
