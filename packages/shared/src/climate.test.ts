import { describe, expect, it } from 'vitest';
import {
  cropStageAt,
  harvestAt,
  listed,
  monthHint,
  monthlyAt,
  runtimeClimate,
  yearlyThings,
  type ClimateConfig,
  type CropCalendarEntry,
  type CropStage,
  type HarvestConfig,
  type TreeSpecies,
} from './climate';
import { epochDay } from './seasons';
import { Climate, CropCalendarSchema } from './schemas';

it('takes a mix of tree looks, with a source and at least one weight', () => {
  const parses = (trees: unknown) =>
    Climate.safeParse({
      wind: [],
      default: { from: 90, strength: 'breeze' },
      source: 'Synthetic',
      trees,
    }).success;
  expect(parses({ mix: { palm: 2, dome: 1 }, source: 'Synthetic' })).toBe(true);
  expect(parses({ mix: { palm: 2 } })).toBe(false);
  expect(parses({ mix: { palm: 0 }, source: 'Synthetic' })).toBe(false);
  expect(parses({ mix: { baobab: 1 }, source: 'Synthetic' })).toBe(false);
});

const rice = (calendar: CropCalendarEntry[]): ClimateConfig['crops'] => ({
  rice: { calendar, source: 'Synthetic calendar' },
});
const day = (year: number, month: number, date: number) =>
  epochDay(year, month, date) - epochDay(year, 1, 1);
describe('crop calendar', () => {
  const crops = rice([
    { from: '03-01', stage: 'growing' },
    { from: '12-01', stage: 'flooded' },
  ]);
  it('resolves boundaries, middle and both leap-year wraps without mutation', () => {
    const before = JSON.stringify(crops);
    expect(cropStageAt(crops, 2024, day(2024, 3, 1))).toEqual({ stage: 'growing', progress: 0 });
    expect(cropStageAt(crops, 2024, day(2024, 1, 1))).toEqual({
      stage: 'flooded',
      progress: 31 / 91,
    });
    expect(cropStageAt(crops, 2025, day(2025, 1, 1))).toEqual({
      stage: 'flooded',
      progress: 31 / 90,
    });
    expect(cropStageAt(crops, 2024, day(2024, 2, 29))).toEqual({
      stage: 'flooded',
      progress: 90 / 91,
    });
    expect(JSON.stringify(crops)).toBe(before);
  });
  it('skips leap-day starts outside leap years, even with one annual entry', () => {
    const calendar = rice([
      { from: '02-29', stage: 'ripe' },
      { from: '06-01', stage: 'growing' },
    ]);
    expect(cropStageAt(calendar, 2024, day(2024, 2, 29))).toEqual({ stage: 'ripe', progress: 0 });
    expect(cropStageAt(calendar, 2025, day(2025, 3, 1))).toEqual({
      stage: 'growing',
      progress: 273 / 365,
    });
    expect(cropStageAt(calendar, 2024, day(2024, 1, 1))?.progress).toBe(214 / 273);
  });
  it('has no state without a rice calendar', () => {
    expect(cropStageAt(undefined, 2024, 0)).toBeUndefined();
    expect(cropStageAt({}, 2024, 0)).toBeUndefined();
    expect(
      Climate.parse({ wind: [], default: { from: 90, strength: 'breeze' }, source: 'Synthetic' })
        .crops,
    ).toBeUndefined();
  });
  it.each(['02-30', '04-31', '2-01', '01-1', '00-10', '13-01'])(
    'rejects invalid date %s',
    (from) => {
      expect(
        CropCalendarSchema.safeParse(
          rice([
            { from, stage: 'fallow' },
            { from: '06-01', stage: 'growing' },
          ])!.rice,
        ).success,
      ).toBe(false);
    },
  );
  it('rejects duplicate dates, one-entry, unsourced and leap-only calendars', () => {
    const good = crops!.rice!;
    expect(CropCalendarSchema.safeParse(good).success).toBe(true);
    for (const invalid of [
      { ...good, calendar: [good.calendar[0]] },
      { ...good, calendar: [good.calendar[0], good.calendar[0]] },
      { ...good, source: '' },
      {
        ...good,
        calendar: [
          { from: '02-29', stage: 'fallow' },
          { from: '02-29', stage: 'growing' },
        ],
      },
    ])
      expect(CropCalendarSchema.safeParse(invalid).success).toBe(false);
  });
});

describe('harvestAt', () => {
  const harvest: HarvestConfig = {
    dryingHours: [8, 16],
    burningHours: [15, 18],
    tractors: true,
    ducks: true,
    source: 'Synthetic',
  };
  const at = (stage: CropStage, progress: number, hour = 12) =>
    harvestAt({ stage, progress }, harvest, hour * 60)!;

  it('ramps drying up through late ripe and down through early harvested', () => {
    expect(at('growing', 0.9).drying).toBe(0);
    expect(at('ripe', 0.25).drying).toBe(0);
    expect(at('ripe', 0.5).drying).toBe(0);
    expect(at('ripe', 0.75).drying).toBeCloseTo(0.5);
    expect(at('ripe', 1).drying).toBe(1);
    expect(at('harvested', 0).drying).toBe(1);
    expect(at('harvested', 0.3).drying).toBeCloseTo(0.5);
    expect(at('harvested', 0.6).drying).toBe(0);
    expect(at('harvested', 0.9).drying).toBe(0);
  });
  it('spreads palay only inside the drying hours, end excluded', () => {
    expect(at('ripe', 1, 7.99).spread).toBe(false);
    expect(at('ripe', 1, 8).spread).toBe(true);
    expect(at('ripe', 1, 15.99).spread).toBe(true);
    expect(at('ripe', 1, 16).spread).toBe(false);
  });
  it('puts tractors on flooded fields and through early harvest only', () => {
    expect(at('flooded', 0.9).tractors).toBe(0.5);
    expect(at('harvested', 0.59).tractors).toBe(0.5);
    expect(at('harvested', 0.6).tractors).toBe(0);
    expect(at('growing', 0.5).tractors).toBe(0);
    expect(
      harvestAt({ stage: 'flooded', progress: 0 }, { ...harvest, tractors: false }, 720),
    ).toMatchObject({ tractors: 0 });
  });
  it('lets ducks out on harvested fields only', () => {
    expect(at('harvested', 0.95).ducks).toBe(1);
    expect(at('flooded', 0).ducks).toBe(0);
    expect(
      harvestAt({ stage: 'harvested', progress: 0 }, { ...harvest, ducks: false }, 720),
    ).toMatchObject({ ducks: 0 });
  });
  it('burns straw between 10 % and 60 % of harvested, inside its hours', () => {
    expect(at('harvested', 0.09, 16).burning).toBe(false);
    expect(at('harvested', 0.1, 16).burning).toBe(true);
    expect(at('harvested', 0.59, 16).burning).toBe(true);
    expect(at('harvested', 0.6, 16).burning).toBe(false);
    expect(at('harvested', 0.3, 12).burning).toBe(false);
  });
  it('shows no smoke without burning hours and no scene without a config or a crop', () => {
    const { burningHours: _, ...noSmoke } = harvest;
    expect(harvestAt({ stage: 'harvested', progress: 0.3 }, noSmoke, 16 * 60)?.burning).toBe(false);
    expect(harvestAt({ stage: 'harvested', progress: 0.3 }, undefined, 720)).toBeUndefined();
    expect(harvestAt(undefined, harvest, 720)).toBeUndefined();
  });
  it('follows the calendar across a leap year', () => {
    const crops = rice([
      { from: '01-01', stage: 'ripe' },
      { from: '03-01', stage: 'harvested' },
    ]);
    const midpoint = (year: number) =>
      harvestAt(cropStageAt(crops, year, day(year, 2, 28)), harvest, 720)!.drying;
    // 58 of 60 days ripe in 2024, 58 of 59 in 2025.
    expect(midpoint(2024)).toBeCloseTo((58 / 60 - 0.5) / 0.5);
    expect(midpoint(2025)).toBeCloseTo((58 / 59 - 0.5) / 0.5);
  });
});

describe('harvest, mist and showers config', () => {
  const base = { wind: [], default: { from: 90, strength: 'breeze' }, source: 'Synthetic' };
  const calendar = [
    { from: '03-01', stage: 'growing' },
    { from: '12-01', stage: 'flooded' },
  ];
  const harvest = { dryingHours: [8, 16], tractors: true, ducks: false, source: 'Synthetic' };
  const parses = (rice: object) =>
    Climate.safeParse({ ...base, crops: { rice: { calendar, source: 'S', ...rice } } }).success;

  it('takes an optional harvest with optional burning hours', () => {
    expect(parses({})).toBe(true);
    expect(parses({ harvest })).toBe(true);
    expect(parses({ harvest: { ...harvest, burningHours: [15, 18] } })).toBe(true);
  });
  it.each([
    ['hours out of range', { dryingHours: [8, 25] }],
    ['negative hours', { dryingHours: [-1, 16] }],
    ['reversed hours', { dryingHours: [16, 8] }],
    ['reversed burning hours', { burningHours: [18, 15] }],
    ['no source', { source: '' }],
    ['an unknown key', { wet: true }],
  ])('rejects a harvest with %s', (_, change) => {
    expect(parses({ harvest: { ...harvest, ...change } })).toBe(false);
  });
  it('wants twelve densities in range and a source', () => {
    const months = Array.from({ length: 12 }, () => 0.5);
    const mist = (value: object) => Climate.safeParse({ ...base, mist: value }).success;
    expect(mist({ months, source: 'S' })).toBe(true);
    expect(mist({ months: months.slice(1), source: 'S' })).toBe(false);
    expect(mist({ months: [...months, 0.5], source: 'S' })).toBe(false);
    expect(mist({ months: [1.5, ...months.slice(1)], source: 'S' })).toBe(false);
    expect(mist({ months: [-0.1, ...months.slice(1)], source: 'S' })).toBe(false);
    expect(mist({ months })).toBe(false);
  });
  it('wants the rainy days of twelve months and their source', () => {
    const rainyDays = [19, 13, 12, 8, 10, 12, 15, 12, 15, 21, 23, 31];
    const showers = (value: object) => Climate.safeParse({ ...base, showers: value }).success;
    expect(showers({ rainyDays, source: 'S' })).toBe(true);
    expect(showers({ rainyDays: rainyDays.slice(1), source: 'S' })).toBe(false);
    expect(showers({ rainyDays: [32, ...rainyDays.slice(1)], source: 'S' })).toBe(false);
    expect(showers({ rainyDays: [-1, ...rainyDays.slice(1)], source: 'S' })).toBe(false);
    expect(showers({ rainyDays })).toBe(false);
    expect(showers({ rainyDays, source: 'S', chance: 1 })).toBe(false);
  });
});

describe('monthly values', () => {
  const values = [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5];
  it('has each in the middle of its month and goes from one to the next', () => {
    expect(monthlyAt(values, 2025, day(2025, 2, 15))).toBe(1);
    expect(monthlyAt(values, 2024, day(2024, 2, 15) + 0.5)).toBe(1);
    expect(monthlyAt(values, 2025, day(2025, 6, 20))).toBe(0);
    const later = monthlyAt(values, 2025, day(2025, 3, 1));
    expect(later).toBeGreaterThan(0.4);
    expect(later).toBeLessThan(0.6);
  });
  it('runs from December into January without a jump', () => {
    const [last, first] = [monthlyAt(values, 2024, day(2024, 12, 31)), monthlyAt(values, 2025, 0)];
    expect(last - first).toBeGreaterThan(0);
    expect(last - first).toBeLessThan(0.02);
  });
});

describe('the year in a pack', () => {
  const months = Array.from({ length: 12 }, () => 0.5);
  const parses = (rest: object) =>
    Climate.safeParse({
      wind: [],
      default: { from: 90, strength: 'breeze' },
      source: 'Synthetic',
      ...rest,
    }).success;
  const kind = { name: 'Tree', look: 'dome', share: 0.6, source: 'Synthetic' };
  const trees = (...kinds: object[]) => ({
    trees: { mix: { dome: 1 }, kinds, source: 'Synthetic' },
  });
  it('takes twelve sourced shares, and levels to either side of the banks', () => {
    expect(parses({ grass: { dry: months, source: 'Synthetic' } })).toBe(true);
    expect(parses({ grass: { dry: months } })).toBe(false);
    expect(parses({ grass: { dry: months.slice(1), source: 'Synthetic' } })).toBe(false);
    expect(parses({ rivers: { level: months.map(() => -1), source: 'Synthetic' } })).toBe(true);
    expect(parses({ rivers: { level: months.map(() => -2), source: 'Synthetic' } })).toBe(false);
  });
  it('takes kinds of tree that share a look', () => {
    const flowers = { color: '#ff4a1f', months, carpet: 0.5 };
    expect(parses(trees({ ...kind, flowers, leaves: months }))).toBe(true);
    expect(parses(trees({ ...kind, flowers: { ...flowers, color: '#FF4A1F' } }))).toBe(true);
    expect(parses(trees({ ...kind, flowers: { ...flowers, color: 'red' } }))).toBe(false);
    expect(parses(trees(kind, { ...kind, share: 0.5 }))).toBe(false);
    expect(parses(trees(kind, { ...kind, look: 'palm' }))).toBe(true);
    expect(parses(trees(...Array.from({ length: 9 }, () => ({ ...kind, share: 0.1 }))))).toBe(
      false,
    );
  });
  it('gives palms and conifers no year, which their drawings have no room for', () => {
    const turning = { color: '#e8532a', months };
    const flowers = { ...turning, carpet: 0.5 };
    for (const year of [{ flowers }, { leaves: months }, { turning }]) {
      expect(parses(trees({ ...kind, ...year }))).toBe(true);
      for (const look of ['palm', 'needle'])
        expect(parses(trees({ ...kind, look, ...year })), look).toBe(false);
    }
    expect(parses(trees({ ...kind, look: 'needle' }))).toBe(true);
  });
});

it('leaves what the sources say out of a page, and all else in', () => {
  const calendar: CropCalendarEntry[] = [{ from: '01-01', stage: 'fallow' }];
  const mist = { months: [0.5] };
  const climate: ClimateConfig = {
    wind: [],
    default: { from: 90, strength: 'breeze' },
    source: 'A long story',
    crops: { rice: { calendar, source: 'Another', notes: 'And its notes' } },
    mist: { ...mist, source: 'A third' },
  };
  expect(runtimeClimate(climate)).toEqual({
    ...climate,
    source: '',
    crops: { rice: { calendar, source: '' } },
    mist: { ...mist, source: '' },
  });
});

describe('the year in words', () => {
  const base: ClimateConfig = {
    wind: [],
    default: { from: 90, strength: 'breeze' },
    source: 'Synthetic',
  };
  const source = 'Synthetic';
  /** January to December, the rest as December. */
  const months = (...values: number[]) =>
    Array.from({ length: 12 }, (_, i) => values[i] ?? values.at(-1)!);
  const kind = (name: string, rest: Partial<TreeSpecies>): TreeSpecies => ({
    name,
    look: 'dome',
    share: 0.1,
    source,
    ...rest,
  });
  const flowers = (...values: number[]) => ({
    flowers: { color: '#ff4a1f', months: months(...values), carpet: 1 },
  });
  const trees = (...kinds: TreeSpecies[]) => ({ trees: { mix: { dome: 1 }, kinds, source } });

  it('lists the things that change, for packs that tell of them', () => {
    expect(yearlyThings(undefined)).toEqual([]);
    expect(yearlyThings({ ...base, ...trees() })).toEqual([]);
    const crops = rice([{ from: '01-01', stage: 'fallow' }]);
    const rivers = { level: months(0), source };
    const grass = { dry: months(0), source };
    expect(yearlyThings({ ...base, rivers })).toEqual(['rivers']);
    expect(yearlyThings({ ...base, ...trees(kind('Fig', {})), grass, rivers, crops })).toEqual([
      'trees',
      'grass',
      'rivers',
      'fields',
    ]);
    expect(['a', 'a b', 'a b c'].map((names) => listed(names.split(' ')))).toEqual([
      'a',
      'a and b',
      'a, b and c',
    ]);
  });

  it('names what flowers, the fullest first and at most three, then what turns and what is bare', () => {
    const climate = {
      ...base,
      ...trees(
        kind('Fire tree', flowers(0.3, 1, 1, 0.2)),
        kind('Narra', { ...flowers(0.8, 0, 0.6, 0.29), leaves: months(0.2, 0.2, 1) }),
        kind('Acacia (rain tree)', { leaves: months(0.5, 0.4, 1) }),
        kind('Talisay', { turning: { color: '#e8532a', months: months(0.3, 0.4, 0.3) } }),
        kind('Banaba', flowers(0, 0, 0.7, 0)),
        kind('Kakawate', flowers(0, 0, 0.5, 0)),
      ),
    };
    // In flower with hardly a leaf is in flower.
    expect(monthHint(climate, 1)).toBe('Narra and fire trees in flower.');
    expect(monthHint(climate, 2)).toBe(
      'Fire trees in flower. Talisay changing color. Narra and acacia mostly bare.',
    );
    expect(monthHint(climate, 3)).toBe('Fire trees, banaba and narra in flower.');
    expect(monthHint(climate, 4)).toBeUndefined();
  });

  it('says how dry the grass is and how the rivers stand, and in a plain month that all is green', () => {
    const climate = {
      ...base,
      ...trees(kind('Fig', {})),
      grass: { dry: months(0.25, 0.7, 0.24), source },
      rivers: { level: months(-0.3, 0.5, 0.4), source },
    };
    expect(monthHint(climate, 1)).toBe('Grass dry in patches. Rivers low.');
    expect(monthHint(climate, 2)).toBe('Grass dry. Rivers full.');
    expect(monthHint(climate, 12)).toBe('Trees and grass green.');
    expect(monthHint({ ...base, rivers: climate.rivers }, 12)).toBeUndefined();
    expect(monthHint(undefined, 1)).toBeUndefined();
  });
});
