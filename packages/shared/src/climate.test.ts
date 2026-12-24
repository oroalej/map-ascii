import { describe, expect, it } from 'vitest';
import {
  cropStageAt,
  FIELD_PLANTS,
  FIELD_STAGES,
  harvestAt,
  MAX_LOWLANDS,
  stageAt,
  type ClimateConfig,
  type CropCalendarEntry,
  type CropStage,
  type HarvestConfig,
} from './climate';
import { epochDay } from './seasons';
import { Climate, CropCalendarSchema, FieldCropSchema } from './schemas';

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

describe('stageAt', () => {
  const corn = [
    { from: '02-10', stage: 'sprouting' },
    { from: '03-10', stage: 'growing' },
    { from: '05-01', stage: 'ripe' },
    { from: '06-01', stage: 'cut' },
    { from: '07-15', stage: 'bare' },
  ] as const;
  it('goes through the stages of any calendar, each from none of it to all', () => {
    const seen: string[] = [];
    let last = stageAt(corn, 2026, -1);
    for (let at = 0; at < 365; at++) {
      const now = stageAt(corn, 2026, at);
      if (now.stage === last.stage) expect(now.progress).toBeGreaterThan(last.progress);
      else {
        seen.push(now.stage);
        expect(now.progress).toBe(0);
        expect(last.progress).toBeGreaterThan(0.95);
      }
      last = now;
    }
    expect(seen).toEqual(corn.map(({ stage }) => stage));
  });
  it('follows farms that are ahead or behind over the turn of the year', () => {
    // Half a year either way is as far as a farm keeps from the calendar.
    for (const off of [-182, -40, 40, 182])
      for (const at of [0, 100, 364]) {
        const start = epochDay(2026, 1, 1) + at + off;
        const year = off < 0 && at + off < 0 ? 2025 : at + off > 364 ? 2027 : 2026;
        expect(stageAt(corn, 2026, at + off)).toEqual(
          stageAt(corn, year, start - epochDay(year, 1, 1)),
        );
      }
  });
  it('knows the stage of every farm of a year that is over in half of it', () => {
    const early = [
      { from: '01-05', stage: 'sprouting' },
      { from: '06-15', stage: 'bare' },
    ] as const;
    const late = [
      { from: '07-20', stage: 'sprouting' },
      { from: '12-20', stage: 'bare' },
    ] as const;
    for (const at of [0, 364])
      for (const off of [-182, 0, 182]) {
        const day = ((at + off + 365) % 365) + 1;
        expect(stageAt(early, 2026, at + off).stage).toBe(day >= 5 && day < 166 ? 'sprouting' : 'bare'); // prettier-ignore
        expect(stageAt(late, 2026, at + off).stage).toBe(day >= 201 && day < 354 ? 'sprouting' : 'bare'); // prettier-ignore
      }
  });
  it('is what rice goes by as well', () => {
    const crops = rice([
      { from: '01-10', stage: 'flooded' },
      { from: '05-05', stage: 'ripe' },
    ])!;
    for (const at of [0, 9, 124, 300])
      expect(cropStageAt(crops, 2026, at)).toEqual(stageAt(crops.rice!.calendar, 2026, at));
  });
  it('throws at a date there is not', () => {
    expect(() => stageAt([{ from: '02-30', stage: 'cut' }], 2026, 0)).toThrow('02-30');
  });
});

describe('crops beside rice', () => {
  const corn = {
    plant: 'corn',
    areas: [{ share: 0.35, bounds: [123.2, 13.6, 123.3, 13.7] }, { share: 0 }],
    calendar: [
      { from: '02-01', stage: 'sprouting' },
      { from: '05-01', stage: 'ripe' },
    ],
    stagger: { days: 30, offSeason: 0.4, source: 'Synthetic' },
    source: 'Synthetic',
    notes: 'Made up',
  };
  const parses = (change: object = {}) => FieldCropSchema.safeParse({ ...corn, ...change }).success;
  it('takes a good one, with as little as it needs', () => {
    expect(FieldCropSchema.parse(corn)).toEqual(corn);
    expect(parses({ stagger: undefined, notes: undefined })).toBe(true);
    for (const plant of FIELD_PLANTS) expect(parses({ plant })).toBe(true);
    for (const share of [0, 1]) expect(parses({ areas: [{ share }] })).toBe(true);
    const calendar = FIELD_STAGES.map((stage, i) => ({ from: `0${i + 1}-15`, stage }));
    expect(parses({ calendar })).toBe(true);
  });
  it.each([
    ['a share over 1', { areas: [{ share: 1.01 }] }],
    ['a share below 0', { areas: [{ share: -0.1 }] }],
    ['no share', { areas: [{ bounds: [123.2, 13.6, 123.3, 13.7] }] }],
    ['a plant nobody can draw', { plant: 'abaca' }],
    ['nowhere to grow', { areas: [] }],
    ['a place from east to west', { areas: [{ share: 1, bounds: [123.3, 13.6, 123.2, 13.7] }] }],
    ['half a place', { areas: [{ share: 1, bounds: [123.2, 13.6] }] }],
    ['two stages that start on one day', { calendar: [corn.calendar[0], { from: '02-01', stage: 'cut' }] }], // prettier-ignore
    ['a stage of rice', { calendar: [corn.calendar[0], { from: '03-01', stage: 'flooded' }] }],
    ['a stage nobody knows', { calendar: [corn.calendar[0], { from: '03-01', stage: 'silking' }] }],
    ['a day there is not', { calendar: [corn.calendar[0], { from: '04-31', stage: 'cut' }] }],
    ['a single stage', { calendar: [corn.calendar[0]] }],
    ['only leap days', { calendar: [{ from: '02-29', stage: 'cut' }, { from: '02-29', stage: 'ripe' }] }], // prettier-ignore
    ['farms off by a season', { stagger: { ...corn.stagger, days: 91 } }],
    ['more farms off season than there are', { stagger: { ...corn.stagger, offSeason: 1.2 } }],
    ['a stagger from nowhere', { stagger: { days: 3, offSeason: 0 } }],
    ['no source', { source: '' }],
    ['an unknown key', { color: 'green' }],
  ])('refuses %s', (_, change) => {
    expect(parses(change)).toBe(false);
  });
  it('come with rice in a climate, at least one of them if any', () => {
    const climate = (crops: object) =>
      Climate.safeParse({ wind: [], default: { from: 90, strength: 'breeze' }, source: 'S', crops })
        .success;
    const { calendar } = rice([
      { from: '03-01', stage: 'growing' },
      { from: '12-01', stage: 'flooded' },
    ])!.rice!;
    const stagger = { days: 25, offSeason: 0.65, source: 'S' };
    expect(climate({ rice: { calendar, source: 'S', stagger }, others: [corn] })).toBe(true);
    expect(climate({ rice: { calendar, source: 'S', stagger: { ...stagger, days: 2.5 } } })).toBe(
      false,
    );
    expect(climate({ rice: { calendar, source: 'S' }, others: [] })).toBe(false);
    // The farms they grow on are those of the rice.
    expect(climate({ others: [corn] })).toBe(false);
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
  it('has some palay dry all year where farms keep dates of their own', () => {
    const dryingWith = (stage: CropStage, progress: number, offSeason: number) =>
      harvestAt({ stage, progress }, harvest, 720, { offSeason })!.drying;
    expect(dryingWith('growing', 0.5, 0)).toBe(0);
    expect(dryingWith('growing', 0.5, 0.6)).toBeGreaterThan(0);
    expect(dryingWith('growing', 0.5, 0.6)).toBeLessThan(dryingWith('growing', 0.5, 1));
    // The harvest itself is as busy as ever.
    expect(dryingWith('ripe', 1, 0.6)).toBe(1);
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
  it('has no scene without a config or a crop', () => {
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
  it('wants low ground that floods to be circles in the world, and their source', () => {
    const land = { name: 'Low', at: [123.2, 13.6], radius: 200 };
    const floods = (value: object) => Climate.safeParse({ ...base, floods: value }).success;
    expect(floods({ lowlands: [land], source: 'S' })).toBe(true);
    expect(floods({ lowlands: [land], source: 'S', notes: 'N' })).toBe(true);
    expect(floods({ lowlands: [], source: 'S' })).toBe(false);
    expect(floods({ lowlands: [land] })).toBe(false);
    expect(floods({ lowlands: [{ ...land, radius: 0 }], source: 'S' })).toBe(false);
    expect(floods({ lowlands: [{ ...land, at: [13.6, 123.2] }], source: 'S' })).toBe(false);
    expect(floods({ lowlands: Array(MAX_LOWLANDS + 1).fill(land), source: 'S' })).toBe(false);
  });
});
