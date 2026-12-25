import { describe, expect, it } from 'vitest';
import type { Farm } from '../farms';
import { farmWith, fieldOn } from '../testing';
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
        expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.75);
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
