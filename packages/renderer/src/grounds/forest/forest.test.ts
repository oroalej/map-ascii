import { expect, it } from 'vitest';
import { placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { takes } from '../rounds';
import { FOREST, GROUND } from '../testing';
import { PLANTED, plantedTrees } from './planted';
import { TEND, Tenders, tendingOf } from './tenders';

const meters = (at: readonly [number, number]) => GROUND.meters(at);
const south = (year: number) => plantedTrees(FOREST, year).map((tree) => ({ ...tree, y: meters(tree.at)[1] - meters(placeAt(0, 0))[1] })); // prettier-ignore
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 420, midnight: 0, zoom: 19, wide: 1, tall: 1.4 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false, wet: 0, rain: 0 },
    bounds: [...placeAt(-10, 110), ...placeAt(110, -10)],
    ...over,
  }) as unknown as WildScene;

it('is planted part by part, and its trees grow', () => {
  expect(south(2019)).toEqual([]);
  const [first, both, now] = [south(2020), south(2022), south(2026)];
  expect(first.length).toBeGreaterThan(150);
  for (const { y } of first) expect(y).toBeGreaterThan(49);
  expect(both.length).toBeGreaterThan(1.7 * first.length);
  expect(now).toHaveLength(both.length);
  const mean = (all: typeof now) => all.reduce((sum, { high }) => sum + high, 0) / all.length;
  expect(mean(now)).toBeGreaterThan(mean(both) + 1.5);
  // What was planted last does badly, but at the edge.
  const poor = now.filter(({ y, at: [lng] }) => y < 40 && y > PLANTED.verge && lng > placeAt(12, 0)[0] && lng < placeAt(88, 0)[0]); // prettier-ignore
  expect(mean(poor)).toBeLessThan(0.7 * mean(now.filter(({ y }) => y > 55)));
  expect(plantedTrees(FOREST, 2026)).toEqual(plantedTrees(FOREST, 2026));
});

it('stands in rows, inside its edge', () => {
  for (const { y, at } of south(2026)) {
    const off = (100 - y) / 5 - 0.5;
    expect(Math.abs(off - Math.round(off)) * 5).toBeLessThanOrEqual(PLANTED.off + 0.01);
    const x = meters(at)[0] - meters(placeAt(0, 0))[0];
    expect(Math.min(x, 100 - x, y, 100 - y)).toBeGreaterThanOrEqual(PLANTED.edge - 0.01);
  }
});

it('has somebody water it early and late on dry days, once there is something to water', () => {
  for (let trip = 0; trip < 60; trip++)
    expect(takes(tendingOf(FOREST, meters, 9, trip), TEND.pace[0])).toBeLessThan(TEND.every);
  const many = (forest: typeof FOREST, over?: Partial<WildScene>) => {
    const tenders = new Tenders([forest], GROUND);
    let [people, showers] = [0, 0];
    const heard = new Set<string>();
    for (let time = 5000; time < 5400; time += 2) {
      const { added = [], touches = [], cues = [] } = tenders.update(scene({ time, ...over }));
      people = Math.max(people, added.length);
      showers = Math.max(showers, touches.length);
      for (const { kind } of cues) heard.add(kind);
    }
    return [people > 0, showers > 0, [...heard]];
  };
  expect(many(FOREST)).toEqual([true, true, ['sprinkle']]);
  for (const over of [
    { minutes: 720 },
    { minutes: 1380 },
    { rain: 0.4 },
    { storm: true },
    { wide: 5 },
  ])
    // prettier-ignore
    expect(many(FOREST, over)).toEqual([false, false, []]);
  expect(many({ ...FOREST, seen: 2016 })).toEqual([false, false, []]);
});

it('waves back to who clicks somebody', () => {
  const tenders = new Tenders([FOREST], GROUND);
  let time = 5000;
  let one = tenders.update(scene({ time })).added?.[0];
  while (!one && time < 6500) one = tenders.update(scene({ time: (time += 5) })).added?.[0];
  tenders.poke([one!.lng, one!.lat]);
  tenders.update(scene({ time: time + 0.1 }));
  const now = tenders.update(scene({ time: time + 0.2 })).added!.find(({ drawSeed }) => drawSeed === one!.drawSeed); // prettier-ignore
  expect(now!.emoji).toMatchObject({ mood: 'wave', poke: true });
});
