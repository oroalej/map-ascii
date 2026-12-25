import { describe, expect, it } from 'vitest';
import { curveAt, placeShare, rhythmFor, districtFactor, type CityLifeConfig } from '@atlas/shared';
import { City } from '@atlas/shared/schemas';

const cityFiles = import.meta.glob('../cities/naga/city.json', { eager: true, import: 'default' });
const life = City.parse(Object.values(cityFiles)[0]).life as CityLifeConfig;
const MONDAY = 1;
const SATURDAY = 6;
const SUNDAY = 0;
const out = (kind: 'vehicle' | 'person', hour: number, weekday: number) =>
  curveAt(rhythmFor(life, kind, weekday), hour * 60);
const people = (district: 'centre' | 'home', hour: number, weekday: number) =>
  out('person', hour, weekday) * districtFactor(life, district, { minutes: hour * 60, weekday });

describe("Naga's daily rhythm", () => {
  it('fills Centro by day and empties it at night', () => {
    expect(people('centre', 10, MONDAY)).toBeGreaterThan(2 * people('centre', 22, MONDAY));
    expect(people('centre', 3, MONDAY)).toBeLessThan(0.05);
  });

  it('keeps residential streets quiet at midday and full at dusk', () => {
    expect(people('home', 18, MONDAY)).toBeGreaterThan(1.5 * people('home', 12, MONDAY));
    expect(people('home', 18, MONDAY)).toBeGreaterThan(people('centre', 22, MONDAY));
  });

  it('has Centro busier than home streets at midday, and home streets busier at 22:00', () => {
    expect(people('centre', 12, MONDAY)).toBeGreaterThan(people('home', 12, MONDAY));
    expect(people('home', 22, MONDAY)).toBeGreaterThan(people('centre', 22, MONDAY));
  });

  it('starts weekends later than school days', () => {
    expect(out('vehicle', 7.5, SUNDAY)).toBeLessThan(0.6 * out('vehicle', 7.5, MONDAY));
    expect(out('vehicle', 7.5, SATURDAY)).toBeLessThan(out('vehicle', 7.5, MONDAY));
    expect(people('centre', 12, SATURDAY)).toBeGreaterThan(people('centre', 7, SATURDAY));
  });

  it('crowds churches for Sunday Mass, and no school gates at the weekend', () => {
    const clock = (hour: number, weekday: number) => ({ minutes: hour * 60, weekday });
    expect(placeShare('worship', clock(9, SUNDAY), life)).toBe(1);
    expect(placeShare('worship', clock(14, MONDAY), life)).toBeLessThan(0.2);
    expect(placeShare('school', clock(7.25, MONDAY), life)).toBe(1);
    expect(placeShare('school', clock(7.25, SUNDAY), life)).toBeLessThan(0.05);
  });
});

describe("Naga's parking lots", () => {
  const parking = life.parking!;
  const mall = (hour: number) => curveAt(parking.mall!, hour * 60);
  const lot = (hour: number) => curveAt(parking.lot, hour * 60);

  it('tells the hours of the Time menu apart at the malls', () => {
    expect(mall(6)).toBeLessThan(0.05);
    expect(mall(8)).toBeLessThan(0.15);
    expect(mall(12)).toBeGreaterThan(0.6);
    expect(mall(12)).toBeLessThan(0.8);
    expect(mall(18)).toBe(1);
    expect(mall(22)).toBeLessThan(0.15);
  });

  it('packs the malls from late afternoon to dinner, and not before', () => {
    for (const hour of [16, 17, 18.5]) expect(mall(hour)).toBe(1);
    for (const hour of [10.5, 12.5, 14.5, 20]) expect(mall(hour)).toBeLessThan(0.9);
  });

  it('fills the other lots before the malls open, and never to the last bay', () => {
    expect(lot(9)).toBeGreaterThan(4 * mall(9));
    for (let hour = 0; hour < 24; hour += 0.5) expect(lot(hour)).toBeLessThan(0.95);
  });

  it('has the malls full from early afternoon at the weekend, with room at noon', () => {
    const { weekdays, factor } = parking.mall_days![0]!;
    expect(weekdays).toEqual([SUNDAY, SATURDAY]);
    expect(factor * mall(14.5)).toBeGreaterThanOrEqual(1);
    expect(factor * mall(12)).toBeLessThan(0.9);
  });

  it('has the attendant there while the malls are open', () => {
    expect(parking.attendant!.hours).toEqual({ from: 10, to: 21 });
    expect(parking.attendant!.source).toMatch(/^Illustrative/);
  });
});
