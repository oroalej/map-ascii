import { describe, expect, it } from 'vitest';
import {
  cropStageAt,
  FIELD_PLANTS,
  FIELD_STAGES,
  harvestAt,
  MAX_LOWLANDS,
  listed,
  monthHint,
  windArrow,
  windName,
  monthlyAt,
  runtimeClimate,
  yearlyThings,
  stageAt,
  type ClimateConfig,
  type CropCalendarEntry,
  type CropStage,
  type HarvestConfig,
  type TreeSpecies,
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
    // And so for what else is about their fields.
    const upland = { areas: [{ share: 0.3 }], plants: { abaca: 3, cassava: 0 }, source: 'S' };
    const palay = { calendar, source: 'S' };
    expect(climate({ rice: palay, upland, lay: true })).toBe(true);
    expect(climate({ upland })).toBe(false);
    expect(climate({ lay: true })).toBe(false);
    expect(climate({ rice: palay, lay: false })).toBe(false);
    for (const wrong of [
      { plants: {} },
      { plants: { abaca: 0 } },
      { plants: { mango: 1 } },
      { areas: [] },
      { source: '' },
    ])
      expect(climate({ rice: palay, upland: { ...upland, ...wrong } })).toBe(false);
  });

  it('may have vegetables by the water, pastures, hedges and whirls of dust among them', () => {
    const problems = (crops: object, kinds: object[] = []) => {
      const { error } = Climate.safeParse({ wind: [], default: { from: 90, strength: 'breeze' }, source: 'S', crops: { rice: palay, ...crops }, ...(kinds.length && { trees: { mix: { dome: 1 }, kinds, source: 'S' } }) }); // prettier-ignore
      return (error?.issues ?? []).map(({ path }) => path.join('.'));
    };
    const palay = { ...rice([{ from: '03-01', stage: 'growing' }, { from: '12-01', stage: 'flooded' }])!.rice! }; // prettier-ignore
    const gardens = { share: 0.8, source: 'S' };
    expect(problems({ gardens, lay: true })).toEqual([]);
    // Only the lay knows what lies beside water.
    expect(problems({ gardens })).toEqual(['crops.gardens']);
    expect(problems({ gardens: { ...gardens, share: 2 }, lay: true })).toEqual(['crops.gardens.share']); // prettier-ignore
    expect(problems({ pastures: { areas: [{ share: 0.1 }], source: 'S' }, whirls: { source: 'S' } })).toEqual([]); // prettier-ignore
    expect(problems({ pastures: { areas: [], source: 'S' }, whirls: {} })).toEqual(['crops.pastures.areas', 'crops.whirls.source']); // prettier-ignore
    // Long strips lie among the lay's lines, and a crop on them needs its calendar.
    const area = { middle: [123.3, 13.6], bearing: 161, size: [1600, 1600] };
    const strips = { areas: [area], plants: { corn: 6, grass: 1 }, source: 'S' };
    expect(problems({ strips, others: [corn], lay: true })).toEqual([]);
    expect(problems({ strips, others: [corn] })).toEqual(['crops.strips']);
    expect(problems({ strips, lay: true })).toEqual(['crops.strips.plants.corn']);
    expect(problems({ strips: { ...strips, plants: { grass: 0 } }, lay: true })).toEqual(['crops.strips.plants']); // prettier-ignore
    expect(problems({ strips: { ...strips, areas: [{ ...area, bearing: 180 }] }, others: [corn], lay: true })).toEqual(['crops.strips.areas.0.bearing']); // prettier-ignore
    const hedges = { share: 0.5, tree: 'Kakawate', source: 'S' };
    const kind = { name: 'Kakawate', look: 'dome', share: 1, source: 'S' };
    expect(problems({ hedges }, [kind])).toEqual([]);
    expect(problems({ hedges: { ...hedges, tree: 'Narra' } }, [kind])).toEqual(['crops.hedges.tree']); // prettier-ignore
    expect(problems({ hedges })).toEqual(['crops.hedges.tree']);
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
    expect(parses({ harvest: { ...harvest, nightBurning: [18.75, 23] } })).toBe(true);
  });
  it.each([
    ['hours out of range', { dryingHours: [8, 25] }],
    ['negative hours', { dryingHours: [-1, 16] }],
    ['reversed hours', { dryingHours: [16, 8] }],
    ['reversed burning hours', { burningHours: [18, 15] }],
    ['a reversed night of burning', { nightBurning: [23, 19] }],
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
    const level = months.map(() => 0);
    const planted = (plants: object) => parses({ rivers: { level, plants, source: 'Synthetic' } });
    const plants = { bloom: level, jams: level, weeds: level, source: 'Synthetic' };
    expect(planted(plants)).toBe(true);
    expect(planted({ ...plants, weeds: months.map(() => 1.2) })).toBe(false);
    expect(planted({ bloom: level, jams: level, weeds: level })).toBe(false);
  });
  it('takes kinds of tree that share a look', () => {
    const flowers = { color: '#ff4a1f', months, carpet: 0.5 };
    expect(parses(trees({ ...kind, flowers, leaves: months }))).toBe(true);
    expect(parses(trees({ ...kind, flowers: { ...flowers, color: '#FF4A1F' } }))).toBe(true);
    expect(parses(trees({ ...kind, flowers: { ...flowers, color: 'red' } }))).toBe(false);
    expect(parses(trees(kind, { ...kind, share: 0.5 }))).toBe(false);
    expect(parses(trees(kind, { ...kind, look: 'palm' }))).toBe(true);
    expect(parses(trees(...Array.from({ length: 13 }, () => ({ ...kind, share: 0.07 }))))).toBe(
      false,
    );
  });
  it('takes the color of new leaves only where old ones fall', () => {
    expect(parses(trees({ ...kind, leaves: months, young: '#e2745c' }))).toBe(true);
    expect(parses(trees({ ...kind, leaves: months, young: 'red' }))).toBe(false);
    expect(parses(trees({ ...kind, young: '#e2745c' }))).toBe(false);
  });
  it('takes a season’s wind with a manner, and cool if it is', () => {
    const wind = { months: [12, 1], from: 45, strength: 'breeze' };
    expect(parses({ wind: [wind] })).toBe(true);
    expect(parses({ wind: [{ ...wind, manner: 'steady', cool: true }] })).toBe(true);
    expect(parses({ wind: [{ ...wind, manner: 'wild' }] })).toBe(false);
  });
  it('takes the bamboo along its rivers, with a source for it', () => {
    const banks = { name: 'Bamboo', look: 'bamboo', share: 0.4, source: 'Synthetic' };
    const along = (more: object) => ({
      trees: { ...trees(kind).trees, banks: { ...banks, ...more } },
    });
    expect(parses(along({}))).toBe(true);
    for (const wrong of [{ share: 0 }, { share: 1.2 }, { look: 'dome' }, { source: undefined }])
      expect(parses(along(wrong)), JSON.stringify(wrong)).toBe(false);
  });
  it('takes a few old giants, each look once, with a source for each', () => {
    const giant = { name: 'Old balete', look: 'dense', share: 0.5, source: 'Synthetic' };
    const with_ = (...kinds: object[]) => ({
      trees: { ...trees(kind).trees, old: { share: 0.3, kinds } },
    });
    const flowers = { color: '#ffffff', months, carpet: 0.1, fluff: true };
    expect(parses(with_(giant, { ...giant, look: 'lofty', flowers, leaves: months }))).toBe(true);
    expect(parses(with_(giant, giant))).toBe(false);
    expect(parses(with_())).toBe(false);
    for (const wrong of [{ look: 'dome' }, { share: 1.1 }, { source: undefined }])
      expect(parses(with_({ ...giant, ...wrong })), JSON.stringify(wrong)).toBe(false);
  });
  it('takes a wood’s floor, trees along the creeks, and the trees of a place by kinds it has', () => {
    const with_ = (more: object) => ({ trees: { ...trees(kind).trees, ...more } });
    const source = 'Synthetic';
    expect(parses(with_({ floor: { leaves: months, source } }))).toBe(true);
    expect(parses(with_({ floor: { leaves: months.slice(1), source } }))).toBe(false);
    expect(parses(with_({ creeks: { share: 0.8, source } }))).toBe(true);
    for (const wrong of [{ share: 1.2, source }, { share: 0.8 }])
      expect(parses(with_({ creeks: wrong })), JSON.stringify(wrong)).toBe(false);
    const highway = (of: object, more = {}) => with_({ mix: { dome: 1, palm: 1 }, places: { highway: { of, source, ...more } } }); // prettier-ignore
    expect(parses(highway({ Tree: 0.6, palm: 0.4 }, { planted: 0.5 }))).toBe(true);
    expect(parses(highway({ Tree: 0.6, palm: 0.5 }))).toBe(false);
    expect(parses(highway({ Mango: 0.6 }))).toBe(false);
    expect(parses(highway({ Tree: 0.6 }, { planted: 2 }))).toBe(false);
    expect(parses(with_({ places: { moon: { of: { Tree: 0.6 }, source } } }))).toBe(false);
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
  const low = { at: [1, 2] as [number, number], radius: 3 };
  const climate: ClimateConfig = {
    wind: [],
    default: { from: 90, strength: 'breeze' },
    source: 'A long story',
    crops: { rice: { calendar, source: 'Another', notes: 'And its notes' } },
    mist: { ...mist, source: 'A third' },
    floods: { lowlands: [{ name: 'A street by the river', ...low }], source: 'A fourth' },
  };
  expect(runtimeClimate(climate)).toEqual({
    ...climate,
    source: '',
    crops: { rice: { calendar, source: '' } },
    mist: { ...mist, source: '' },
    floods: { lowlands: [{ name: '', ...low }], source: '' },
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
    const shower = { ...trees().trees, shower: { months: months(1), source } };
    expect(yearlyThings({ ...base, trees: shower })).toEqual(['trees']);
    const crops = rice([{ from: '01-01', stage: 'fallow' }]);
    const rivers = { level: months(0), source };
    const grass = { dry: months(0), source };
    expect(yearlyThings({ ...base, rivers })).toEqual(['rivers']);
    const termites = { months: months(0.3), source };
    expect(yearlyThings({ ...base, rivers, termites })).toEqual(['rivers', 'winged termites']);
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
    // What was bare two months ago and is not now has new leaves.
    expect(monthHint(climate, 3)).toBe(
      'Fire trees, banaba and narra in flower. New leaves on acacia.',
    );
    expect(monthHint(climate, 4)).toBe('New leaves on narra and acacia.');
    expect(monthHint(climate, 5)).toBeUndefined();
  });

  it('names the wind of a season, and from which side it comes', () => {
    const wind: ClimateConfig['wind'] = [
      { name: 'Amihan (northeast monsoon)', months: [11, 12], from: 45, strength: 'breeze' },
      { months: [6], from: 225, strength: 'breeze' },
    ];
    const climate = { ...base, wind, showers: { rainyDays: months(10), source } };
    expect(windName(climate, 12)).toBe('Amihan');
    expect(monthHint(climate, 12)).toBe('Amihan wind from the northeast.');
    for (const month of [6, 9]) {
      expect(windName(climate, month)).toBeUndefined();
      expect(monthHint(climate, month)).toBeUndefined();
    }
    expect(yearlyThings(climate)).toEqual(['wind', 'showers']);
    expect([0, 44, 200, 350, -90].map(windArrow)).toEqual(['↓', '↙', '↑', '↓', '→']);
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
    // Whatever flies then comes last, and does not make a green month any less green.
    const flying = { ...climate, termites: { months: months(0.25, 0.24, 0, 0.9), source } };
    expect(monthHint(flying, 1)).toBe(
      'Grass dry in patches. Rivers low. Winged termites at the lamps.',
    );
    expect(monthHint(flying, 2)).toBe('Grass dry. Rivers full.');
    expect(monthHint(flying, 4)).toBe('Trees and grass green. Winged termites at the lamps.');
  });
});
