import { describe, expect, it } from 'vitest';
import { Reapers, roundAt as reapedAt } from './crews/reapers';
import { roundOf, teamAt, gapsAt, Till, roundAt } from './crews/till';
import {
  cornerOf,
  Look,
  plotLook,
  shiftOf,
  toneOf,
  workOf,
  WORK,
  type Farm,
  type Job,
} from './farms';
import { laneAt } from './fronts';
import { LAND, STRIPS as SHAPE, type Spot } from './land';
import { LONG } from './lay';
import { AREA, CROPS, farmsOn, fieldOn, LONG_FARMS, striped, STRIPS } from './testing';

const GROWS = { ...CROPS, strips: STRIPS };
const farmsAt = (day: number) => {
  const farms = farmsOn(day, undefined, striped.lay, GROWS);
  return LONG_FARMS.map(({ block, half }) => farms.at(block, half));
};
const DAYS = Array.from({ length: 24 }, (_, i) => 8 + 15 * i);
const YEAR = DAYS.map(farmsAt);
const working = (job: Job): Farm => {
  const farm = YEAR.flat().find((one) => one.job === job && one.strips === 'two');
  if (!farm) throw new Error(`Nobody to ${job}`);
  return farm;
};
/** What each strip of a farm looks like and how far that is, or its only one. */
const strips = (farm: Farm) =>
  (farm.strips === 'one' ? [0] : [0, 3]).map((at) => {
    const plot = farm.plots[at]!;
    return `${plotLook(farm, plot, -1, 0).before} ${toneOf(farm, plot).toFixed(3)}`;
  });
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('a farm of long strips', () => {
  it('is twice as long as others, straight, without a hut, in two strips or one', () => {
    for (const { long, strips, home, turned, border, cuts, plots } of LONG_FARMS) {
      expect([long, home, turned]).toEqual([LONG, undefined, false]);
      expect(strips).toBeDefined();
      expect(border).toBeGreaterThanOrEqual(SHAPE.border[0]);
      expect(border).toBeLessThanOrEqual(SHAPE.border[1]);
      // Whole meters that a byte has room for.
      for (const cut of cuts.flat())
        expect([Number.isInteger(cut), cut < 256]).toEqual([true, true]);
      expect(plots.reduce((sum, { size }) => sum + size[0] * size[1], 0)).toBeCloseTo(LONG * LAND.deep, 6); // prettier-ignore
    }
    const whole = LONG_FARMS.filter(({ strips }) => strips === 'one').length / LONG_FARMS.length;
    expect(Math.abs(whole - SHAPE.whole)).toBeLessThan(0.15);
  });

  it('has the same shade from end to end of a strip, and another one beside it', () => {
    /** Those of a column of blocks, one after another across it. */
    const shades = LONG_FARMS.filter(({ block }) => block[1] === 1)
      .sort((a, b) => a.block[2] - b.block[2] || a.half - b.half)
      .flatMap(({ plots, strips }) => {
        const own = plots.map((plot) => plot.own);
        for (const row of [0, 3]) expect(new Set(own.slice(row, row + 3)).size).toBe(1);
        if (strips === 'one') expect(own[3]).toBe(own[0]);
        return strips === 'one' ? [own[0]!] : [own[0]!, own[3]!];
      });
    expect(shades.length).toBeGreaterThan(16);
    for (let i = 1; i < shades.length; i++)
      expect(Math.abs(shades[i]! - shades[i - 1]!)).toBeGreaterThan(0.2);
  });
});

describe('what is on the strips', () => {
  it('is one crop from end to end, and seldom the same as beside it', () => {
    let [same, pairs] = [0, 0];
    for (const farm of YEAR.flat()) {
      for (const row of [0, 3]) {
        const looks = farm.plots
          .slice(row, row + 3)
          .map((plot) => plotLook(farm, plot, -1, 0).before);
        expect(new Set(looks).size).toBe(1);
      }
      if (farm.strips !== 'two') continue;
      const [one, other] = strips(farm);
      same += +(one === other);
      pairs++;
    }
    expect(pairs).toBeGreaterThan(500);
    expect(same / pairs).toBeLessThan(0.15);
  });

  it('goes with the seasons: green while the corn grows, and brown before it is sown', () => {
    const EARTH: readonly number[] = [Look.ridges, Look.mud, Look.dry, Look.stalks, Look.trash];
    const brown = (day: number) => {
      const looks = farmsAt(day).flatMap((farm) =>
        strips(farm).map((look) => +look.split(' ')[0]!),
      );
      return looks.filter((look) => EARTH.includes(look)).length / looks.length;
    };
    // CROPS in testing.ts: bare from January, up in May, cut in October.
    expect(brown(20)).toBeGreaterThan(0.5);
    expect(brown(170)).toBeLessThan(0.35);
    // Never all of them the same.
    expect(brown(20)).toBeLessThan(0.95);
    expect(brown(170)).toBeGreaterThan(0);
  });

  it('is what the pack names, and never rice', () => {
    const plants = new Set(YEAR.flat().map(({ plant }) => plant));
    expect(plants).toEqual(new Set(['corn', 'sugarcane', 'mixed', 'grass']));
    const only = farmsOn(150, undefined, striped.lay, { ...CROPS, strips: { ...STRIPS, plants: { camote: 1 } } }); // prettier-ignore
    for (const { block, half } of LONG_FARMS) expect(only.at(block, half).look).toBe(Look.camote);
  });
});

describe('work on the strips', () => {
  it('is on one strip of the two, and takes twice as long to a piece of it', () => {
    for (const job of ['plow', 'pick', 'cut'] as const) {
      const farm = working(job);
      expect(new Set(farm.order.map(({ row }) => row))).toEqual(new Set([farm.row]));
      expect(farm.order).toHaveLength(3);
      expect(workOf(farm, job).seconds).toBe(2 * WORK[job].seconds);
      // The other one has nobody, and stays as it is.
      const other = farm.plots.find(({ row }) => row !== farm.row)!;
      const look = plotLook(farm, other, farm.order.indexOf(other), 1234);
      expect(look.after).toBe(look.before);
    }
    // Dry earth: it is stalks that go under, and no water comes in before.
    expect(workOf(working('plow'), 'plow')).toMatchObject({ before: Look.stalks, after: Look.ridges }); // prettier-ignore
    expect(YEAR.flat().some(({ job }) => job === 'fill' || job === 'plant' || job === 'herd')).toBe(false); // prettier-ignore
  });

  it('has the plow where the furrow ends, and no jump on the way round', () => {
    const farm = working('plow');
    const { seconds, rest } = workOf(farm, 'plow');
    const [round, gaps, lasts] = [roundOf(farm), gapsAt(farm, 0.3, 0.5), (3 + rest) * seconds];
    const start = 4 * lasts - roundAt(farm, 'plow', 0);
    let before: Spot | undefined;
    let seen = 0;
    for (let t = 0; t < lasts; t += 0.5) {
      const time = start + t;
      const { plow, works } = teamAt(farm, round, time, gaps);
      if (before) expect(apart(plow.at, before), `${t}`).toBeLessThan(2.5);
      before = plow.at;
      if (!works) continue;
      const { turn, done } = shiftOf(farm, 'plow', time);
      const plot = farm.order[turn]!;
      const lane = laneAt(plot.size, WORK.plow.lane, cornerOf('plow', plot), done);
      const front: Spot = [plot.at[0] + lane.at[0], plot.at[1] + lane.at[1]];
      expect(apart(plow.at, front)).toBeLessThan(1.4);
      seen++;
    }
    expect(seen).toBeGreaterThan(200);
  });

  it('shows whoever does it on their strip, and is over by night', () => {
    const [west, south, east, north] = [-180, -90, 180, 90];
    const on = { bounds: [west, south, east, north] as [number, number, number, number], ground: striped }; // prettier-ignore
    for (const [job, crew] of [
      ['plow', new Till()],
      ['pick', new Reapers()],
      ['cut', new Reapers()],
    ] as const) {
      const farm = working(job);
      const { seconds, walk, rest } = workOf(farm, job);
      const at = job === 'plow' ? roundAt(farm, job, 0) : reapedAt(farm, job, 0);
      const time = 4 * (3 + rest) * seconds - at + seconds + walk + 0.4 * (seconds - walk);
      const { added = [] } = crew.update(fieldOn(farm, { ...on, time }));
      expect(added.length, job).toBeGreaterThan(0);
      const { added: late = [] } = crew.update(fieldOn(farm, { ...on, time, out: () => false }));
      // But for the plow, which stays on the field.
      expect(late.length, job).toBeLessThan(added.length);
      expect(
        late.every(({ fieldLabel }) => fieldLabel === 'Plow (simulated)'),
        job,
      ).toBe(true);
    }
  });
});

it('has a name of its own for every farm of an area', () => {
  expect(new Set(LONG_FARMS.map(({ seed }) => seed)).size).toBe(LONG_FARMS.length);
  for (const { block } of LONG_FARMS) expect(block[0]).toBe(AREA);
});
