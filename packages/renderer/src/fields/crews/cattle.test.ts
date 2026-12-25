import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../../life/simulate';
import { cornerOf, roundOf, shiftOf, WORK } from '../farms';
import { laneAt } from '../fronts';
import { farmsOn, farmWith, fieldOn, ground, placeIn } from '../testing';
import { Cattle, cowAt, herdOf } from './cattle';

const farms = farmsOn();
const farm = farmWith('graze', 0, farms);
const herd = herdOf(farm);
const labels = (added: readonly VisibleAgent[] = []) => new Set(added.map(({ fieldLabel }) => fieldLabel)); // prettier-ignore

describe('a herd', () => {
  it('walks on without a jump, all the way round', () => {
    const round = roundOf('graze', farm.order.length);
    for (let i = 0; i < herd; i++) {
      let last = cowAt(farm, i, herd, 0).at;
      for (let time = 0.5; time <= round; time += 0.5) {
        const { at } = cowAt(farm, i, herd, time);
        // Slower than people walk.
        expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.75);
        last = at;
      }
    }
  });

  it('stands where the grass has just been eaten, side by side', () => {
    for (let time = 0; time < 9000; time += 53) {
      const { turn, since, done } = shiftOf(farm, 'graze', time);
      if (since < WORK.graze.walk + 200) continue;
      const plot = farm.order[turn]!;
      const { way, at: front } = laneAt(plot.size, WORK.graze.lane, cornerOf('graze', plot), done);
      const all = Array.from({ length: herd }, (_, i) => cowAt(farm, i, herd, time).at);
      for (const [x, y] of all) {
        const behind = (plot.at[0] + front[0] - x) * way;
        expect(behind).toBeGreaterThan(-1);
        expect(behind).toBeLessThan(9);
        expect(y).toBeGreaterThan(plot.at[1]);
        expect(y).toBeLessThan(plot.at[1] + plot.size[1]);
      }
      const across = all.map(([, y]) => y).sort((a, b) => a - b);
      across.slice(1).forEach((y, i) => expect(y - across[i]!).toBeGreaterThan(1));
    }
  });

  it('is never at the very end of a plot, where a hedge would hide all of it', () => {
    for (let time = 0; time < 12000; time += 31) {
      const { turn, since } = shiftOf(farm, 'graze', time);
      if (since < WORK.graze.walk) continue;
      const { at, size } = farm.order[turn]!;
      for (let i = 0; i < herd; i++) {
        const [x] = cowAt(farm, i, herd, time).at;
        expect(x - at[0]).toBeGreaterThan(2.5);
        expect(at[0] + size[0] - x).toBeGreaterThan(2.5);
      }
    }
  });

  it('is smaller where the crowd is, and shows only from close up', () => {
    expect(herdOf(farm, 0.1)).toBe(2);
    expect(new Cattle().update(fieldOn(farm)).added).toHaveLength(herd);
    expect(new Cattle().update(fieldOn(farm, { wide: 6 })).added).toBeUndefined();
  });

  it('lies down when nobody is out', () => {
    expect(labels(new Cattle().update(fieldOn(farm)).added)).toEqual(new Set(['Cattle grazing (simulated)'])); // prettier-ignore
    const night = new Cattle().update(fieldOn(farm, { out: () => false }));
    expect(labels(night.added)).toEqual(new Set(['Cattle resting (simulated)']));
  });
});

it('has the one that is clicked look up, for a while', () => {
  const cattle = new Cattle();
  const cow = cattle.update(fieldOn(farm)).added![1]!;
  cattle.poke([cow.lng, cow.lat]);
  const said = (clock: number, minutes = 12 * 60) =>
    (cattle.update(fieldOn(farm, { clock, minutes })).added ?? []).filter(({ emoji }) => emoji);
  const [answers, ...others] = said(1);
  expect(others).toEqual([]);
  expect(answers).toMatchObject({ drawSeed: cow.drawSeed, vehicle: 'carabao', emoji: { mood: 'yummy', wordless: true } }); // prettier-ignore
  expect(said(3, 23 * 60)[0]!.emoji!.mood).toBe('sleepy');
  expect(said(20)).toEqual([]);
  // Nothing for a click on bare grass.
  const [x, y] = placeIn(farm, cow);
  cattle.poke(ground.mapIn(farm, [x, y + 40]));
  expect(said(21)).toEqual([]);
});
