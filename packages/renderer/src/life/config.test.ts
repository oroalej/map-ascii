import { describe, expect, it } from 'vitest';
import { hotAt, cropWork, activityChanged, activityLevels, LOW_SUN, lowSun } from './config';
import { CROP_STAGES, type ParkingConfig } from '@atlas/shared';

it('scales only ordinary farm attendance and preserves absent-calendar values', () => {
  const clock = { minutes: 480, weekday: 2 };
  const base = activityLevels(1, clock);
  expect(base.places.farm).toBeGreaterThan(0);
  expect(activityLevels(1, { ...clock, crop: undefined })).toEqual(base);
  expect(activityLevels(1).places.farm).toBe(activityLevels(1).person);
  for (const [i, stage] of CROP_STAGES.entries()) {
    expect(cropWork(stage, 0)).toBe([0.15, 0.8, 1, 0.35, 0.6, 1][i]);
    expect(cropWork(stage, 0.4)).toBe([0.15, 0.8, 0.5, 0.35, 0.6, 0.25][i]);
    const scaled = activityLevels(1, { ...clock, crop: { stage, progress: 0.4 } });
    expect(scaled.places.farm).toBe(base.places.farm * cropWork(stage, 0.4));
    expect({ ...scaled, places: { ...scaled.places, farm: base.places.farm } }).toEqual(base);
  }
});

describe('midday heat', () => {
  it.each([
    [659, 0, 60, false],
    [660, 0, 45, true],
    [869, 0, 60, true],
    [870, 0, 60, false],
    [720, 0.01, 60, false],
    [720, 1, 60, false],
    [720, 0, 44, false],
    [720, 0, 45, true],
    [undefined, 0, 60, false],
    [720, 0, undefined, false],
  ] as const)('checks minute %s, rain %s, altitude %s', (minutes, rain, altitude, expected) => {
    expect(hotAt(minutes, rain, altitude)).toBe(expected);
  });
});

describe('the low sun', () => {
  const dusk = { minutes: 1035, rain: 0, sunAltitude: 3 };
  it('comes up before noon and goes down after it', () => {
    expect(lowSun({ ...dusk, minutes: 375 })).toBe('sunrise');
    expect(lowSun(dusk)).toBe('sunset');
  });
  it('is there only while it is low, under an open sky without rain', () => {
    for (const sunAltitude of LOW_SUN.altitude)
      expect(lowSun({ ...dusk, sunAltitude }), `${sunAltitude}`).toBe('sunset');
    for (const change of [
      { sunAltitude: -2.1 },
      { sunAltitude: 7.1 },
      { sunAltitude: undefined },
      { rain: 0.01 },
      { cover: LOW_SUN.cover + 0.01 },
    ])
      expect(lowSun({ ...dusk, ...change }), JSON.stringify(change)).toBeUndefined();
  });
});

describe('how full the lots of malls are', () => {
  const parking: ParkingConfig = {
    lot: [[8, 0.5]],
    centre: [[8, 0.5]],
    home: [[8, 0.5]],
    mall: [
      [10, 0.2],
      [16, 1],
      [22, 0.1],
    ],
    mall_days: [
      { weekdays: [0, 6], factor: 1.25 },
      { weekdays: [1], factor: 0.5 },
    ],
    source: 'test',
  };
  const at = (hour: number, weekday: number, config = parking) =>
    activityLevels(1, { minutes: hour * 60, weekday, life: { parking: config } });
  const mall = (hour: number, weekday: number) => at(hour, weekday).parking!.mall!;

  it('follows their own curve, past midnight too', () => {
    expect(mall(13, 3)).toBeCloseTo(0.6);
    expect(mall(16, 3)).toBe(1);
    expect(mall(4, 3)).toBeCloseTo(0.15);
    expect(at(13, 3).parking!.lot).toBe(0.5);
  });

  it('is fuller or emptier on days of their own, and never more than full', () => {
    expect(mall(13, 6)).toBeCloseTo(0.75);
    expect(mall(13, 0)).toBeCloseTo(0.75);
    expect(mall(13, 1)).toBeCloseTo(0.3);
    expect(mall(16, 6)).toBe(1);
    // Other lots know no such days.
    expect(at(13, 6).parking!.lot).toBe(0.5);
  });

  it('is left out for a city whose malls keep the hours of its other lots', () => {
    const { mall: _mall, mall_days: _days, ...plain } = parking;
    expect(at(13, 6, plain).parking).toEqual({ lot: 0.5, centre: 0.5, home: 0.5 });
  });

  it('counts as a change of what is out', () => {
    expect(activityChanged(at(13, 3), at(13, 3))).toBe(false);
    expect(activityChanged(at(13, 3), at(13, 6))).toBe(true);
  });
});
