import {
  CROP_STAGES,
  epochDay,
  FIELD_PLANTS,
  FIELD_STAGES,
  type ClimateConfig,
  type FieldCropConfig,
} from '@atlas/shared';
import { City } from '@atlas/shared/schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  atWork,
  cornerOf,
  coverOf,
  farmDays,
  Farms,
  growthOf,
  isToil,
  jobOf,
  JOBS,
  laneTimes,
  Look,
  plotLook,
  roundOf,
  shiftOf,
  toneOf,
  WORK,
  workClock,
  WORKDAY,
  type Farm,
  type Job,
  type PlotLook,
  type Toil,
} from './farms';
import { Front } from './fronts';
import { BLOCK, FieldLay, OPEN } from './lay';
import { farmShape, Ground, inFarm, LAND, type FarmShape, type Spot } from './land';
import { ANCHOR, bent, BENDS, CROPS, farmsOn, farmWith } from './testing';

/** On the plots of the uplands and round a hut, whatever the season. */
const MIXED = [Look.yard, Look.cassava, Look.camote, Look.abaca, Look.coconut];
const TOILS = Object.keys(WORK) as Toil[];
const PLAIN = new FieldLay();
const DAY = 24 * 60 * 60;
/** The farms of so many blocks each way round one. */
const shapesNear = (reach: number, [i0, j0]: readonly [number, number] = [0, 0]): FarmShape[] => {
  const out: FarmShape[] = [];
  for (let i = i0 - reach; i <= i0 + reach; i++)
    for (let j = j0 - reach; j <= j0 + reach; j++)
      out.push(farmShape(PLAIN, [OPEN, i, j], 0), farmShape(PLAIN, [OPEN, i, j], 1));
  return out;
};
const SHAPES = shapesNear(16, [40, -9]);

it('has a farm for every job on one day', () => {
  const farms = farmsOn();
  // There are vegetables only where a line is water (testing.ts `BENDS`).
  for (const job of JOBS)
    if (job !== 'tend') expect(farmWith(job, 0, farms).order.length).toBeGreaterThan(0);
});

describe('dates of their own', () => {
  it('has all keep to the calendar without any, and most near it with some', () => {
    for (const shape of SHAPES) expect(farmDays(shape, undefined)).toBe(0);
    const days = SHAPES.map((shape) => farmDays(shape, { days: 25, offSeason: 0 }));
    expect(Math.max(...days.map(Math.abs))).toBeLessThanOrEqual(25);
    const mean = days.reduce((sum, day) => sum + day, 0) / days.length;
    expect(Math.abs(mean)).toBeLessThan(1);
    // More of them close to it than far from it.
    const near = days.filter((day) => Math.abs(day) <= 8).length / days.length;
    expect(near).toBeGreaterThan(0.45);
    expect(near).toBeLessThan(0.7);
    expect(Math.min(...days)).toBeLessThan(-15);
    expect(Math.max(...days)).toBeGreaterThan(15);
  });

  it('spreads those off season evenly over the year, near any place', () => {
    for (const middle of [
      [0, 0],
      [-200, 77],
    ] as const) {
      const days = shapesNear(4, middle).map((shape) =>
        farmDays(shape, { days: 25, offSeason: 1 }),
      );
      expect(Math.max(...days.map(Math.abs))).toBeLessThanOrEqual(182);
      const months = Array<number>(12).fill(0);
      for (const day of days) months[Math.min(11, Math.floor((day + 182) / 30.4))]!++;
      // 162 farms, 13 or 14 to a month.
      expect(Math.min(...months)).toBeGreaterThanOrEqual(8);
      expect(Math.max(...months)).toBeLessThanOrEqual(20);
    }
  });

  it('has as many off season as the pack says, and leaves the others as they were', () => {
    const off = SHAPES.filter((shape) => farmDays(shape, { days: 0, offSeason: 0.3 }) !== 0).length;
    expect(off / SHAPES.length).toBeCloseTo(0.3, 1);
    for (const shape of SHAPES.slice(0, 200)) {
      const [less, more] = [0.3, 0.6].map((offSeason) => farmDays(shape, { days: 25, offSeason }));
      if (Math.abs(less!) > 25) expect(more).toBe(less);
    }
  });
});

describe('jobs', () => {
  it('gives each to as many farms as it should, while there is any of it to do', () => {
    const chores = [
      ['guard', 0.5, 0, 1],
      ['reap', 0.3, 0.4, 0.8],
    ] as const;
    const shares = (progress: number) => {
      const jobs = SHAPES.map((shape) => jobOf(shape, chores, progress));
      return ['guard', 'reap', undefined].map(
        (job) => jobs.filter((is) => is === job).length / jobs.length,
      );
    };
    const [guard, reap, none] = shares(0.4);
    expect(guard).toBeCloseTo(0.5, 1);
    expect(reap).toBeCloseTo(0.3, 1);
    expect(none).toBeCloseTo(0.2, 1);
    // Too early or too late for the reapers, and nobody else takes their place.
    for (const progress of [0.39, 0.81])
      expect(shares(progress)).toEqual([guard, 0, none! + reap!]);
    expect(jobOf(SHAPES[0]!, undefined, 0.5)).toBeUndefined();
  });

  it('has work only where there are plots enough on farmland, and only on those', () => {
    const farms = farmsOn(150, () => true);
    // Only what lies in the first two fifths of a farm is farmland.
    const near = ({ turned, block }: FarmShape, [u, v]: Spot) =>
      (turned ? v - block[2] * LAND.block : u - block[1] * LAND.block) < 41;
    const some = farmsOn(150, (shape, at) => near(shape, inFarm(shape, at)));
    const none = farmsOn(150, () => false);
    let worked = 0;
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 24; j++)
        for (const half of [0, 1] as const) {
          const [all, part, bare] = [farms, some, none].map((of) => of.at([OPEN, i, j], half));
          const round = [[0, 0], [0, 1], [0, 2], [1, 2], [1, 1], [1, 0]].filter(([row, col]) => row !== all!.home?.row || col !== all!.home?.col); // prettier-ignore
          // All the way round, but for the plot that somebody lives on.
          expect(all!.order.map(({ row, col }) => [row, col])).toEqual(round);
          expect(round).toHaveLength(all!.home ? 5 : 6);
          expect(part!.order.length).toBeGreaterThan(0);
          for (const { at, size } of part!.order) expect(at[0] + 0.92 * size[0]).toBeLessThan(41);
          expect(bare!.order).toEqual([]);
          expect(bare!.job).toBeUndefined();
          // A flock needs most of a farm.
          if (all!.job === 'herd') expect(part!.job).toBeUndefined();
          else if (part!.job) expect(part!.job).toBe(all!.job);
          if (part!.job) worked++;
          // What grows there is the same either way.
          expect([part!.stage, part!.progress, part!.look]).toEqual([all!.stage, all!.progress, all!.look]); // prettier-ignore
        }
    expect(worked).toBeGreaterThan(50);
  });

  it('has nobody where the map says nothing, until it does', () => {
    const farms = new Farms(
      () => undefined,
      () => true,
    );
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 10 });
    const [here, there] = [farms.at([OPEN, 1, 1], 0), farms.at([OPEN, 6, 1], 0)];
    expect(here).toMatchObject({ order: [], job: undefined });
    // Once that part of it is in, its farms are worked out anew.
    const { news } = farms;
    const [x, y] = here.middle;
    farms.recover(() => true, [[x - 1, y - 1, x + 1, y + 1]]);
    expect(farms.news).toBeGreaterThan(news);
    expect(farms.at([OPEN, 1, 1], 0).order).toHaveLength(6);
    expect(farms.at([OPEN, 6, 1], 0)).toBe(there);
  });

  it('keeps only so many of them', () => {
    const farms = farmsOn(10);
    const [first, second] = [farms.at([OPEN, 0, 0], 0), farms.at([OPEN, 0, 0], 1)];
    for (let i = 1; i <= 7999; i++)
      for (const half of [0, 1] as const) farms.at([OPEN, i, 0], half);
    expect(farms.at([OPEN, 0, 0], 0)).toBe(first);
    farms.at([OPEN, -1, 0], 0);
    expect(farms.at([OPEN, 0, 0], 1)).toBe(second);
    expect(farms.at([OPEN, 0, 0], 0)).not.toBe(first);
  });

  it('has another look at one of a place that has changed, also when its shape is long gone', () => {
    const farms = farmsOn(10);
    const [here, there] = [[OPEN, 0, 0] as const, [OPEN, 1, 0] as const];
    farms.at(here, 0);
    farms.at(there, 0);
    // The next day it is worked out last, and so of the shapes and the farms not the same ones go.
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 11 });
    for (let i = 2; i < 8000; i++) for (const half of [0, 1] as const) farms.at([OPEN, i, 0], half);
    const farm = farms.at(here, 0);
    for (let i = 8000; i < 8004; i++) farms.at([OPEN, i, 0], 0);
    expect(farms.at(here, 0)).toBe(farm);
    farms.recover(() => true, [farm.box]);
    expect(farms.at(here, 0)).not.toBe(farm);
  });

  it('shows one as it was while there is no time for it, however often the day changes', () => {
    const lay = new FieldLay();
    const farms = new Farms(
      () => true,
      () => false,
      lay,
    );
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 10 });
    const [one, other] = [farms.at([OPEN, 0, 0], 0), farms.at([OPEN, 0, 0], 1)];
    const left = vi.spyOn(lay.spare, 'left').mockReturnValue(false);
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 40 });
    expect(farms.soon([OPEN, 0, 0], 0)).toBe(one);
    left.mockReturnValueOnce(true);
    const next = farms.soon([OPEN, 0, 0], 0);
    expect(next).not.toBe(one);
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 70 });
    expect(farms.soon([OPEN, 0, 0], 0)).toBe(next);
    expect(farms.soon([OPEN, 0, 0], 1)).toBe(other);
    expect(farms.soon([OPEN, 9, 9], 1)).toBeUndefined();
  });

  it('keeps a farm all day, and has another look at it the next', () => {
    const farms = farmsOn(10);
    const farm = farms.at([OPEN, 3, 4], 1);
    expect(farms.at([OPEN, 3, 4], 1)).toBe(farm);
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 10 });
    expect(farms.at([OPEN, 3, 4], 1)).toBe(farm);
    farms.update({ crops: CROPS, year: 2026, dayOfYear: 11 });
    const next = farms.at([OPEN, 3, 4], 1);
    expect(next).not.toBe(farm);
    expect(next.key).toBe(farm.key);
    const keys = new Set<number>();
    for (let i = -20; i < 20; i++)
      for (let j = -20; j < 20; j++) for (const half of [0, 1] as const) keys.add(farms.at([OPEN, i, j], half).key); // prettier-ignore
    expect(keys.size).toBe(3200);
  });
});

const packs = import.meta.glob('../../../content/cities/*/city.json', {
  eager: true,
  import: 'default',
});
const calendars = Object.values(packs).flatMap((pack) => City.parse(pack).climate?.crops ?? []);
// With less than that off season most farms do the same at once, as a pack may well have it.
it.each(calendars.filter(({ rice }) => (rice?.stagger?.offSeason ?? 0) >= 0.4))(
  'has somebody at every job near any place on any day, where the farms keep dates of their own',
  (crops) => {
    const farms = new Farms(
      () => true,
      () => false,
    );
    const jobs = JOBS.filter((job) => !['pick', 'cut', 'graze', 'tend'].includes(job));
    const away: number[] = [];
    for (let day = 0; day < 365; day += 13) {
      farms.update({ crops, year: 2026, dayOfYear: day });
      const [i, j] = [(day * 7) % 160, -((day * 11) % 160)];
      const nearest = new Map<Job, number>();
      for (let di = -8; di <= 8; di++)
        for (let dj = -8; dj <= 8; dj++)
          for (const half of [0, 1] as const) {
            const { job } = farms.at([OPEN, i + di, j + dj], half);
            if (job) nearest.set(job, Math.min(nearest.get(job) ?? Infinity, Math.hypot(di, dj)));
          }
      for (const job of jobs) {
        // Never more than some 800 m off.
        expect(nearest.get(job), `${job} on day ${day}`).toBeLessThanOrEqual(8);
        away.push(nearest.get(job)!);
      }
    }
    // And mostly among the closest 40 blocks, which reach 3.6 of them.
    away.sort((a, b) => a - b);
    expect(away[Math.floor(away.length * 0.8)]).toBeLessThan(3.6);
  },
);

describe('what grows', () => {
  const others = (more: Partial<FieldCropConfig>[]) =>
    more.map((over) => ({ ...CROPS.others[0]!, ...over }));
  const plantsOf = (crops: ClimateConfig['crops'], lies = () => true) => {
    const farms = new Farms(() => true, lies);
    farms.update({ crops, year: 2026, dayOfYear: 100 });
    return Array.from({ length: 60 }, (_, i) =>
      Array.from({ length: 30 }, (_, j) => [
        farms.at([OPEN, i, j], 0).plant,
        farms.at([OPEN, i, j], 1).plant,
      ]),
    ).flat();
  };
  const shareOf = (plants: string[][], plant: string) =>
    plants.flat().filter((is) => is === plant).length / plants.flat().length;

  it('is something else on as many farms as the pack says, by whole blocks', () => {
    const { rice } = CROPS;
    const plants = plantsOf({ rice, others: others([{ areas: [{ share: 0.25 }] }, { plant: 'sugarcane', areas: [{ share: 0.1 }] }]) }); // prettier-ignore
    for (const [one, other] of plants) expect(one).toBe(other);
    expect(shareOf(plants, 'corn')).toBeCloseTo(0.25, 1);
    expect(shareOf(plants, 'sugarcane')).toBeCloseTo(0.1, 1);
    expect(shareOf(plants, 'rice')).toBeCloseTo(0.65, 1);
    expect(shareOf(plantsOf({ rice }), 'rice')).toBe(1);
    expect(shareOf(plantsOf({ rice, others: others([{ areas: [{ share: 0 }] }]) }), 'rice')).toBe(
      1,
    );
    expect(shareOf(plantsOf({ rice, others: others([{ areas: [{ share: 1 }] }]) }), 'corn')).toBe(
      1,
    );
  });

  it('is that only where the pack says', () => {
    const { rice } = CROPS;
    const [east, west] = [
      [1, 0, 2, 1],
      [-2, 0, -1, 1],
    ] as [number, number, number, number][];
    const crops = {
      rice,
      others: others([
        { areas: [{ share: 1, bounds: west! }, { share: 1, bounds: east! }] }, // prettier-ignore
        { plant: 'sugarcane', areas: [{ share: 0.5 }] },
      ]),
    };
    const farms = new Farms(
      () => true,
      ({ block }, bounds) => (bounds === east ? block[1] > 20 : bounds === west && block[1] < 10),
    );
    farms.update({ crops, year: 2026, dayOfYear: 100 });
    const between = new Set<string>();
    for (let i = 0; i < 30; i++)
      for (let j = 0; j < 20; j++) {
        const { plant } = farms.at([OPEN, i, j], 0);
        if (i > 20 || i < 10) expect(plant).toBe('corn');
        else between.add(plant);
      }
    expect([...between].sort()).toEqual(['rice', 'sugarcane']);
  });

  it('looks like something of its own at every stage, and grows up without a step back', () => {
    const looks = new Set<number>();
    const stages = new Set<string>();
    for (const plant of [undefined, ...FIELD_PLANTS]) {
      const crops = {
        rice: { ...CROPS.rice, stagger: { days: 0, offSeason: 0, source: 'test' } },
        ...(plant && { others: others([{ plant, areas: [{ share: 1 }], stagger: { days: 0, offSeason: 0, source: 'test' } }]) }), // prettier-ignore
      };
      const farms = new Farms(
        () => true,
        () => true,
      );
      let before = 0;
      for (let day = 0; day < 365; day++) {
        farms.update({ crops, year: 2026, dayOfYear: day });
        const farm = farms.at([OPEN, 5, 5], 0);
        const { stage, tone, look } = farm;
        stages.add(stage);
        looks.add(look);
        expect(Object.values(Look)).toContain(look);
        expect(tone).toBeGreaterThanOrEqual(0);
        expect(tone).toBeLessThanOrEqual(1);
        // Of corn and cane one look goes through two stages.
        if (plant && (stage === 'sprouting' || stage === 'growing')) {
          expect(tone).toBeGreaterThanOrEqual(before);
          expect(tone - before).toBeLessThan(0.02);
          before = tone;
        }
      }
    }
    expect([...stages].sort()).toEqual([...new Set([...CROP_STAGES, ...FIELD_STAGES])].sort());
    // The rest is only there while somebody works.
    const worked = [...TOILS.flatMap((job) => [WORK[job].before, WORK[job].after]), Look.burnt, Look.beds]; // prettier-ignore
    for (const look of Object.values(Look)) expect(looks.has(look) || worked.includes(look as never) || MIXED.includes(look as never), `${look}`).toBe(true); // prettier-ignore
  });
});

describe('a round of a farm', () => {
  const farmOf = (job: Toil, nth = 0) => farmWith(job, nth, farmsOn(150));
  /** How much of a plot they get done in a second, while they are in a lane. */
  const speedOf = (job: Toil, size: Spot) => {
    const { count, takes } = laneTimes(WORK[job], size);
    return 1 / (count * takes);
  };

  it('goes from plot to plot without a jump, rests, and starts over', () => {
    for (const job of TOILS) {
      const farm = farmOf(job, 1);
      const { seconds, walk, rest } = WORK[job];
      /** The most they get done in a second. */
      const fastest = Math.max(...farm.order.map(({ size }) => speedOf(job, size)));
      const round = roundOf(job, farm.order.length);
      expect(round).toBe((farm.order.length + rest) * seconds);
      const from = 1.7e9;
      let last = shiftOf(farm, job, from);
      const turns = new Set([last.turn]);
      let rested = 0;
      for (let t = 1; t <= round; t++) {
        const now = shiftOf(farm, job, from + t);
        turns.add(now.turn);
        if (now.rests !== undefined) {
          rested++;
          expect(now).toMatchObject({ turn: farm.order.length - 1, done: 1 });
          if (last.rests === undefined) expect(last.done).toBeGreaterThan(1 - 2 * fastest);
          else expect(now.rests - last.rests).toBeCloseTo(1 / (rest * seconds), 6);
        } else if (now.turn === last.turn && last.rests === undefined) {
          expect(now.since - last.since).toBeCloseTo(1, 4);
          expect(now.done).toBeGreaterThanOrEqual(last.done);
          expect(now.done - last.done).toBeLessThan(1.01 * fastest);
          // Nothing is done while they are still on their way.
          if (now.since <= walk) expect(now.done).toBe(0);
        } else {
          expect(now.turn).toBe(last.rests === undefined ? (last.turn + 1) % (rest ? Infinity : farm.order.length) : 0); // prettier-ignore
          expect(now.since).toBeLessThan(1.001);
          if (last.rests === undefined) expect(last.done).toBeGreaterThan(1 - 2 * fastest);
          else expect(last.rests).toBeGreaterThan(1 - 2 / (rest * seconds));
        }
        last = now;
      }
      expect(turns.size).toBe(farm.order.length);
      expect(Math.abs(rested - rest * seconds)).toBeLessThanOrEqual(1);
      // And then all of it again.
      const [one, again] = [from, from + round].map((time) => shiftOf(farm, job, time));
      expect(again!.turn).toBe(one!.turn);
      expect(again!.since).toBeCloseTo(one!.since, 3);
    }
  });

  it('stands still while they get from one lane to the next, and goes on evenly in each', () => {
    const waits = TOILS.filter((job) => 'turn' in WORK[job]);
    expect(waits).toContain('plant');
    for (const job of TOILS) {
      const farm = farmOf(job, 1);
      const { seconds, walk } = WORK[job];
      const first = shiftOf(farm, job, 0);
      const begins = -(first.turn + (first.rests ?? 0) * WORK[job].rest) * seconds - first.since;
      farm.order.forEach(({ size }, turn) => {
        const { count, takes, turn: wait } = laneTimes(WORK[job], size);
        expect(wait > 0).toBe(waits.includes(job));
        expect(walk + count * takes + (count - 1) * wait).toBeCloseTo(seconds, 6);
        const doneAt = (since: number) => shiftOf(farm, job, begins + turn * seconds + since).done;
        for (let lane = 0; lane < Math.min(count, 5); lane++) {
          const from = walk + lane * (takes + wait);
          for (const share of [0.01, 0.3, 0.8, 0.99])
            expect(doneAt(from + share * takes)).toBeCloseTo((lane + share) / count, 6);
          // All of the lane is done, and nothing of the next one.
          if (lane < count - 1)
            for (const share of [0.01, 0.5, 0.99])
              expect(doneAt(from + takes + share * wait)).toBeCloseTo((lane + 1) / count, 6);
        }
        expect(doneAt(seconds - 0.01)).toBeCloseTo(1, 3);
        expect(doneAt(seconds - 0.01)).toBeLessThanOrEqual(1);
      });
    }
  });

  it('has each farm at a time of its own, also before the clock starts', () => {
    const turns = Array.from({ length: 20 }, (_, i) => shiftOf(farmOf('fill', i), 'fill', 0));
    expect(new Set(turns.map(({ turn, since }) => `${turn} ${Math.round(since)}`)).size).toBeGreaterThan(10); // prettier-ignore
    const farm = farmOf('fill');
    for (const time of [-1, -5000, -1e6]) {
      const { turn, since, done } = shiftOf(farm, 'fill', time);
      expect(turn).toBeGreaterThanOrEqual(0);
      expect(since).toBeGreaterThanOrEqual(0);
      expect(done).toBeGreaterThanOrEqual(0);
    }
  });

  /** How much of a plot looks as it does after the work, 0-1. */
  const workedOf = ({ before, after, front, done }: PlotLook, job: Toil) => {
    const share = front === Front.none ? +(done > 0.5) : done;
    const of = (look: Look) => +(look === WORK[job].after);
    return of(before) * (1 - share) + of(after) * share;
  };

  it('changes a plot only as fast as it is worked, all the way round', () => {
    for (const job of TOILS) {
      const farm = farmOf(job);
      const { seconds, walk, rest, before, after } = WORK[job];
      const most = Math.max(1 / (seconds - walk), 1 / (0.5 * rest * seconds));
      for (const [index, plot] of farm.order.entries()) {
        const shares: number[] = [];
        const looks = new Set<Look>();
        for (let t = 0; t <= roundOf(job, farm.order.length); t += 5) {
          const look = plotLook(farm, plot, index, t);
          looks.add(look.before).add(look.after);
          shares.push(workedOf(look, job));
        }
        expect([...looks].sort()).toEqual([before, after].sort());
        expect(Math.min(...shares), `${job} ${index}`).toBe(0);
        // Grass grows from the moment that they leave.
        expect(Math.max(...shares), `${job} ${index}`).toBeGreaterThan(rest ? 0.99999 : 0.99);
        const jumps = shares.slice(1).map((share, i) => Math.abs(share - shares[i]!));
        expect(Math.max(...jumps)).toBeLessThan(5.02 * most);
      }
    }
  });

  it('shows the plot they are at half done, those before it done, and the rest as it was', () => {
    const farm = farmOf('plant');
    let checked = 0;
    for (let time = 0; time < 6000; time += 97) {
      const { turn, done, rests } = shiftOf(farm, 'plant', time);
      if (rests !== undefined) continue;
      const looks = farm.order.map((plot, i) => plotLook(farm, plot, i, time));
      looks.forEach((look, i) => {
        if (i === turn) {
          expect(look).toMatchObject({ front: Front.lanes, lane: WORK.plant.lane, done });
          expect(look.corner).toEqual(cornerOf('plant', farm.order[i]!));
        } else expect([look.front, look.done]).toEqual([Front.none, i < turn ? 1 : 0]);
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('shows the ground as before anyone came where nothing may move', () => {
    for (const job of TOILS) {
      const farm = farmOf(job);
      for (const [i, plot] of farm.order.entries())
        expect(plotLook(farm, plot, i, undefined)).toMatchObject({
          before: WORK[job].before,
          after: WORK[job].before,
          front: Front.none,
          done: 0,
        });
    }
  });

  it('leaves the plots nobody works as the season has them', () => {
    const farm = farmOf('reap');
    const still = { before: Look.gold, after: Look.gold, front: Front.none, done: 0 };
    const [plot] = farm.order;
    expect(plotLook(farm, plot!, -1, 500)).toMatchObject(still);
    expect(plotLook({ ...farm, job: 'guard' }, plot!, 0, 500)).toMatchObject(still);
    const idle: Farm = { ...farm, job: undefined };
    for (const time of [undefined, 0, 9999])
      expect(plotLook(idle, idle.order[3]!, 3, time)).toMatchObject(still);
  });

  it('lets water in from the ditch between the rows', () => {
    for (const { row, own, ...plot } of farmOf('fill').plots) {
      const [, across] = cornerOf('fill', { row, own, ...plot });
      // The first row's far side, and the second one's near side.
      expect(across).toBe(row === 0);
    }
  });

  it('names what changes the ground', () => {
    expect(JOBS.filter(isToil)).toEqual(JOBS.filter((job) => (TOILS as Job[]).includes(job)));
    expect(isToil(undefined)).toBe(false);
  });
});

describe('the hours', () => {
  const SEEDS = SHAPES.slice(0, 300).map(({ seed }) => seed);
  /** When a farm's people come and go, minutes. */
  const spanOf = (seed: number) => {
    const out = Array.from({ length: 24 * 60 }, (_, at) => at).filter((at) => atWork(seed, at));
    return [out[0]!, out.at(-1)! + 1, out.length] as const;
  };

  it('has people out by day, who come and go one after the other', () => {
    const spans = SEEDS.map(spanOf);
    for (const [from, to, minutes] of spans) {
      expect(Math.abs(from - WORKDAY.from)).toBeLessThanOrEqual(WORKDAY.spread + 1);
      expect(Math.abs(to - WORKDAY.to)).toBeLessThanOrEqual(WORKDAY.spread + 1);
      // Once a day.
      expect(minutes).toBe(to - from);
    }
    expect(new Set(spans.map(([from]) => from)).size).toBeGreaterThan(20);
    expect(new Set(spans.map(([, to]) => to)).size).toBeGreaterThan(20);
  });

  it('goes on by the real clock while they are out, and stands still from dusk to dawn', () => {
    // Midnight somewhere eight hours ahead.
    const midnight = epochDay(2026, 12, 23) * DAY - 8 * 3600;
    for (const seed of SEEDS.slice(0, 12)) {
      const [from, to] = spanOf(seed);
      const at = (day: number, minutes: number) =>
        workClock(seed, midnight + day * DAY + minutes * 60, minutes, midnight + day * DAY);
      for (const day of [0, 1, 2]) {
        const minutes = Array.from({ length: 24 * 60 }, (_, minute) => at(day, minute));
        const steps = minutes.slice(1).map((now, i) => now - minutes[i]!);
        // All of every minute that they are out, and none of the others.
        const out = steps.slice(from, to - 1);
        expect(Math.max(...out.map((step) => Math.abs(step - 60)))).toBeLessThan(0.001);
        expect(Math.max(...steps.slice(0, from - 1), ...steps.slice(to))).toBe(0);
        // In the first and the last of them, some.
        for (const step of [steps[from - 1]!, steps[to - 1]!]) {
          expect(step).toBeGreaterThanOrEqual(0);
          expect(step).toBeLessThanOrEqual(60.001);
        }
        // In the morning all is as it was left, and so it is at midnight.
        expect(at(day + 1, 0)).toBe(minutes.at(-1));
      }
    }
  });

  it('runs on at an hour of the day that was chosen, and stands still at one of the night', () => {
    const now = epochDay(2026, 12, 23) * DAY + 5000;
    for (const seed of SEEDS.slice(0, 20)) {
      for (const minutes of [7 * 60, 12 * 60, 17 * 60])
        for (const t of [0, 0.5, 3600, 80_000])
          expect(workClock(seed, now + t, minutes)).toBe(now + t);
      for (const minutes of [0, 5 * 60, 19 * 60]) {
        const at = workClock(seed, now, minutes);
        for (const t of [0.5, 3600, 50_000]) expect(workClock(seed, now + t, minutes)).toBe(at);
      }
    }
  });
});

describe('farms of the uplands', () => {
  const upland = {
    areas: [{ share: 0.3, bounds: [1, 0, 2, 1] as [number, number, number, number] }],
    plants: { cassava: 1, camote: 1, abaca: 3, coconut: 1 },
    source: 'test',
  };
  const farms = new Farms(
    () => true,
    ({ block }) => block[1] >= 0,
  );
  farms.update({ crops: { ...CROPS, upland }, year: 2026, dayOfYear: 200 });
  const all = shapesNear(24).map(({ block, half }) => farms.at(block, half));
  const mixed = all.filter(({ plant }) => plant === 'mixed');

  it('grow a bit of everything, on as many as the pack says and only where it says', () => {
    expect(mixed.every(({ block }) => block[1] >= 0)).toBe(true);
    expect(mixed.length / all.filter(({ block }) => block[1] >= 0).length).toBeCloseTo(0.3, 1);
    const looks = mixed.flatMap((farm) => farm.plots.map((plot) => coverOf(farm, plot)));
    const share = (look: Look) => looks.filter((is) => is === look).length / looks.length;
    expect(share(Look.abaca)).toBeGreaterThan(2 * share(Look.cassava));
    for (const look of MIXED) expect(share(look), `${look}`).toBeGreaterThan(0.02);
    expect(looks.every((look) => MIXED.includes(look as never))).toBe(true);
  });

  it('have nobody at any of the work of the plain, and each plot at a date of its own', () => {
    for (const farm of mixed.slice(0, 40)) {
      expect(farm.job).toBeUndefined();
      const tones = farm.plots.map((plot) => toneOf(farm, plot));
      expect(new Set(tones).size).toBe(6);
      for (const tone of tones) {
        expect(tone).toBeGreaterThanOrEqual(0);
        expect(tone).toBeLessThan(1);
      }
      for (const [i, plot] of farm.order.entries())
        expect(plotLook(farm, plot, i, 500)).toMatchObject({
          before: coverOf(farm, plot),
          done: 0,
        });
    }
  });
});

describe('farms with a hut', () => {
  it('have nobody work on its plot, and nothing of the crop there', () => {
    const homes = shapesNear(12)
      .map(({ block, half }) => farmsOn().at(block, half))
      .filter(({ home }) => home);
    expect(homes.length).toBeGreaterThan(100);
    for (const farm of homes) {
      expect(farm.order).toHaveLength(5);
      expect(farm.order).not.toContain(farm.home);
      expect(coverOf(farm, farm.home!)).toBe(Look.yard);
    }
  });

  it('have none where its plot is not all farmland, and grow something there instead', () => {
    const farms = farmsOn(150, () => false);
    for (const { block, half } of shapesNear(6)) expect(farms.at(block, half).home).toBeUndefined();
  });
});

it('ends a farm where the fields of the next road or creek begin', () => {
  const farms = farmsOn(150, undefined, bent.lay);
  let cut = 0;
  for (const block of bent.lay.blocks([9000, 9000, 11_500, 11_000]))
    for (const half of [0, 1] as const) {
      const farm = farms.at(block, half);
      const plots = farm.order.length + +!!farm.home;
      cut += +(plots < 6);
      for (const { at, size } of farm.order) {
        const middle = inFarm(farm, [at[0] + size[0] / 2, at[1] + size[1] / 2]);
        expect(bent.lay.blockOf(bent.lay.find(...middle)!)).toEqual([...block]);
      }
    }
  expect(cut).toBeGreaterThan(20);
});

describe('what a year adds', () => {
  const calendar = (dayOfYear: number) => ({ crops: CROPS, year: 2026, dayOfYear });

  it('burns the straw a plot at a time, and has each green again in the same order', () => {
    // Everybody on the same day.
    const crops = { ...CROPS, others: [], rice: { ...CROPS.rice, stagger: { days: 0, offSeason: 0, source: 'test' } } }; // prettier-ignore
    const farms = new Farms(() => true, () => true); // prettier-ignore
    const on = (dayOfYear: number) => {
      farms.update({ crops, year: 2026, dayOfYear });
      return Array.from({ length: 80 }, (_, i) => farms.at([OPEN, i, 3], 0));
    };
    const black = (farm: Farm) => farm.order.filter((plot) => coverOf(farm, plot) === Look.burnt).length; // prettier-ignore
    // The harvest is over on day 151, and the fields lie fallow from day 195.
    const during = on(168);
    const burning = during.filter(({ job }) => job === 'burn');
    expect(burning.length).toBeGreaterThan(8);
    for (const farm of during)
      if (farm.job !== 'burn') expect(black(farm)).toBe(0);
      else {
        expect(black(farm)).toBeGreaterThan(0);
        expect(black(farm)).toBeLessThan(farm.order.length);
        // The first to burn is the first to be green.
        const tones = farm.order.filter((plot) => coverOf(farm, plot) === Look.burnt).map((plot) => toneOf(farm, plot)); // prettier-ignore
        expect(tones).toEqual([...tones].sort((a, b) => b - a));
      }
    const same = (days: readonly number[]) =>
      days.map((day) => on(day).find(({ seed }) => seed === burning[0]!.seed)!);
    const [later, last] = same([185, 196]);
    const tones = (farm: Farm) => farm.order.map((plot) => toneOf(farm, plot));
    expect(black(later!)).toBe(later!.order.length);
    expect(Math.min(...tones(last!))).toBe(1);
  });

  it('has vegetables beside water, and nowhere else', () => {
    const wet = { ...BENDS, lines: BENDS.lines.map((line, i) => ({ ...line, ...(i === 0 && { water: true as const }) })) }; // prettier-ignore
    const lay = new Ground(ANCHOR, wet).lay;
    const shares = [0, 2].map((strip) => {
      const farms = Array.from({ length: 30 }, (_, i) => [0, 1].map((j) => farmShape(lay, [strip, i, j], 0))); // prettier-ignore
      return [0, 1].map((j) => farms.filter((row) => growthOf(row[j]!, calendar(150), () => true).plant === 'vegetables').length); // prettier-ignore
    });
    // Along the water, one block farther in, and along the other line, a road.
    expect(shares[1]).toEqual([0, 0]);
    expect(shares[0]![1]).toBe(0);
    // It is 1,920 m long, and past its end there is nothing but a strip that goes on.
    expect(Math.abs(shares[0]![0]! - 1920 / BLOCK)).toBeLessThanOrEqual(1);
  });

  it('has the grass grow back the longer it was left alone', () => {
    const farm = farmWith('graze');
    for (const time of [500, 4321, 7777]) {
      const { turn } = shiftOf(farm, 'graze', time);
      const n = farm.order.length;
      const back = farm.order.map((plot, i) => ({ ago: (turn - i + n) % n, look: plotLook(farm, plot, i, time) })); // prettier-ignore
      back.sort((a, b) => a.ago - b.ago);
      expect(back[0]!.look).toMatchObject({ before: Look.pasture, after: Look.grazed });
      const up = back.slice(1).map(({ look }) => look.done);
      expect(up).toEqual([...up].sort((a, b) => a - b));
      expect(up[0]).toBeLessThan(0.35);
      // The next one is as good as new.
      expect(up.at(-1)).toBeGreaterThan(0.75);
    }
  });
});
