import { describe, expect, it } from 'vitest';
import { cropStageAt, epochDay, harvestAt } from '@atlas/shared';
import { City } from '@atlas/shared/schemas';

const cityFiles = import.meta.glob('../cities/naga/city.json', { eager: true, import: 'default' });
const climate = City.parse(Object.values(cityFiles)[0]).climate!;
const YEAR = 2026;
const NOON = 12 * 60;
const rice = climate.crops!.rice!;
/** What there is around the fields, for farms that keep to these dates of their own. */
const scene = (month: number, day: number, minutes = NOON, stagger = rice.stagger) =>
  harvestAt(
    cropStageAt(climate.crops, YEAR, epochDay(YEAR, month, day) - epochDay(YEAR, 1, 1)),
    rice.harvest,
    minutes,
    stagger,
  )!;

describe("Naga's harvest scene", () => {
  it('dries the most palay about Sep 4–Oct 22 and Mar 10–Apr 8', () => {
    // As if every farm kept to the calendar.
    const together = { ...rice.stagger!, offSeason: 0 };
    const drying = (month: number, day: number) => scene(month, day, NOON, together).drying;
    expect(drying(9, 3)).toBe(0);
    expect(drying(9, 6)).toBeGreaterThan(0);
    expect(drying(9, 15)).toBe(1);
    expect(drying(10, 21)).toBeGreaterThan(0);
    expect(drying(10, 23)).toBe(0);

    expect(drying(3, 10)).toBe(0);
    expect(drying(3, 12)).toBeGreaterThan(0);
    expect(drying(3, 20)).toBe(1);
    expect(drying(4, 7)).toBeGreaterThan(0);
    expect(drying(4, 9)).toBe(0);

    for (const [month, day] of [
      [9, 15],
      [3, 20],
    ] as const)
      // prettier-ignore
      expect(scene(month, day).drying).toBe(1);
  });

  it('dries some all year, off the farms with dates of their own', () => {
    for (const [month, day] of [
      [1, 15],
      [5, 15],
      [7, 15],
      [12, 15],
    ] as const) {
      expect(scene(month, day).drying).toBeGreaterThan(0.1);
      expect(scene(month, day).drying).toBeLessThan(0.5);
    }
  });

  it('has tractors on the flooded fields of Nov 20', () => {
    expect(scene(11, 5).tractors).toBe(0);
    expect(scene(11, 20).tractors).toBeGreaterThan(0);
  });

  it('covers palay overnight', () => {
    expect(scene(9, 20, 8 * 60).spread).toBe(true);
    expect(scene(9, 20, 22 * 60).spread).toBe(false);
  });

  it('can show mist in any month', () => {
    expect(climate.mist?.months).toHaveLength(12);
    for (const density of climate.mist!.months) expect(density).toBeGreaterThan(0);
  });
});
