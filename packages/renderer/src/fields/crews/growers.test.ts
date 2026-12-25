import { describe, expect, it } from 'vitest';
import type { Farm } from '../farms';
import { HUT, hutIn, type Spot } from '../land';
import { OPEN } from '../lay';
import { farmsOn, farmWith, fieldOn } from '../testing';
import { cowAt } from './cattle';
import { BED, growerAt, Growers } from './growers';

/** On any other farm they do the same: only the beds are the ground's. */
const plain = farmWith('plow');
const lying: Farm = { ...plain, job: 'tend', turned: false };
const FARMS = [lying, { ...lying, turned: true }];
const [morning, noon] = [7 * 60, 12 * 60];

describe('the round of a farmer', () => {
  it('goes without a jump, and no faster than one walks', () => {
    for (const farm of FARMS) {
      let last = growerAt(farm, 0).at;
      for (let time = 0.25; time < 4000; time += 0.25) {
        const { at } = growerAt(farm, time);
        expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.4);
        last = at;
      }
    }
  });

  it('stops only on a path between two beds, on one of the plots', () => {
    for (const farm of FARMS) {
      let stops = 0;
      for (let time = 0; time < 4000; time += 3) {
        const { at, works } = growerAt(farm, time);
        if (!works) continue;
        stops++;
        const across = farm.turned ? 0 : 1;
        const plot = farm.order.find(({ at: from, size }) =>
          at.every((v, axis) => v > from[axis]! && v < from[axis]! + size[axis]!),
        )!;
        expect(plot).toBeDefined();
        const into = ((at[across] - plot.at[across]) / BED) % 1;
        expect(into).toBeCloseTo(0.09, 5);
      }
      expect(stops).toBeGreaterThan(300);
    }
  });
});

it('goes round the hut of its farm, as the cattle do', () => {
  const farms = farmsOn();
  let huts = 0;
  for (let i = 0; i < 60 && huts < 12; i++)
    for (const half of [0, 1] as const) {
      const farm = farms.at([OPEN, i, 11], half);
      if (!farm.home || farm.order.length < 3) continue;
      huts++;
      const [x, y] = hutIn(farm.home);
      const on = ([u, v]: Spot) => Math.abs(u - x) < HUT.long / 2 && Math.abs(v - y) < HUT.deep / 2;
      for (let time = 0; time < 9000; time += 2) {
        expect(on(growerAt(farm, time).at)).toBe(false);
        for (const cow of [0, 3]) expect(on(cowAt(farm, cow, 4, time).at)).toBe(false);
      }
    }
  expect(huts).toBeGreaterThan(5);
});

describe('what they do', () => {
  /** A minute of it, and what was seen and heard. */
  const watch = (more: Parameters<typeof fieldOn>[1], seconds = 240) => {
    const growers = new Growers();
    const labels = new Set<string>();
    let [drops, heard] = [0, 0];
    for (let time = 0; time < seconds; time += 0.5) {
      const { added = [], touches = [], cues = [] } = growers.update(fieldOn(lying, { clock: time, time, ...more })); // prettier-ignore
      for (const { fieldLabel } of added) labels.add(fieldLabel!);
      drops += touches.length;
      heard += cues.length;
    }
    return { labels, drops, heard };
  };

  it('is to water when the sun is low, a splash at each stop', () => {
    const { labels, drops, heard } = watch({ minutes: morning });
    expect(labels).toContain('Farmer watering vegetables (simulated)');
    expect(drops).toBeGreaterThan(100);
    expect(heard).toBeGreaterThan(3);
    expect(heard).toBeLessThan(12);
  });

  it('is to pick at noon or in the rain, with no water', () => {
    for (const more of [{ minutes: noon }, { minutes: morning, rain: 0.5 }]) {
      const { labels, drops, heard } = watch(more);
      expect(labels).toContain('Farmer picking vegetables (simulated)');
      expect([drops, heard]).toEqual([0, 0]);
    }
  });

  it('is nothing at night, and nothing from afar', () => {
    expect(watch({ out: () => false }).labels.size).toBe(0);
    expect(watch({ wide: 6 }).labels.size).toBe(0);
  });

  it('is to answer a click', () => {
    const growers = new Growers();
    const at = (clock: number) => growers.update(fieldOn(lying, { clock, minutes: noon })).added![0]!; // prettier-ignore
    const { lng, lat, emoji } = at(0);
    expect(emoji).toBeUndefined();
    growers.poke([lng, lat]);
    expect(at(1).emoji).toMatchObject({ mood: 'harvest', poke: true });
    expect(at(2).emoji).toBeDefined();
    expect(at(6).emoji).toBeUndefined();
  });
});
