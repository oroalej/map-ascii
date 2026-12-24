// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ground, scene } from './scene.test-utils';
import { Thunder } from './thunder';

let thunder: Thunder;
beforeEach(() => {
  thunder = new Thunder();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const strike = { id: 7, since: 0.2, far: 0.5, side: -1, thunder: 5, twice: false };
const yards = ground({ building: 0.4 });
const storm = (over: Partial<typeof strike> = {}, more: Partial<Surroundings> = {}) =>
  scene({ ...yards, rain: 1, strike: { ...strike, ...over }, ...more });

it('thunders once a strike, as late as it is far, from its side', () => {
  const [peal, ...others] = thunder.step(storm());
  expect(others).toEqual([]);
  expect(peal).toMatchObject({ name: 'thunder', delay: 4.8, level: { pan: -0.7 } });
  for (const since of [0.45, 0.7, 3, 4.9]) expect(thunder.step(storm({ since }))).toEqual([]);
  expect(thunder.step(storm({ id: 8, since: 0.1 }))).toMatchObject([{ name: 'thunder' }]);
  // It doesn't wait for the rain, which takes a few seconds to get going.
  expect(new Thunder().step(storm({}, { rain: 0 }))[0]!.level).toEqual(peal!.level);
});

it('has no thunder without a storm, or for a strike nobody was there to see', () => {
  expect(thunder.step(scene({ rain: 1 }))).toEqual([]);
  for (const since of [2, 5.1, 9]) expect(thunder.step(storm({ since }))).toEqual([]);
});

it('rolls once from afar as rain begins on a mountain in view, unless it storms', () => {
  const seen = scene({ mountainRain: { dark: 0.5, rain: 0, rise: 0 } });
  thunder.rainOnMountain('darkening');
  expect(thunder.step(seen)).toEqual([]);
  thunder.rainOnMountain('raining');
  // Not over the city, but still for whoever looks there soon.
  expect(thunder.step(scene())).toEqual([]);
  const [roll, ...others] = thunder.step(seen);
  expect(others).toEqual([]);
  expect(roll).toMatchObject({ name: 'thunder', delay: 0 });
  // One of those that roll, softer and duller than any of a storm's.
  expect(roll!.take! % 3).toBe(0);
  const farthest = new Thunder().step(storm({ far: 1 }))[0]!.level;
  expect(roll!.level.gain).toBeLessThan(farthest.gain);
  expect(roll!.level.near).toBeLessThanOrEqual(farthest.near!);
  // The same rain says no more, and no dog minds it; the next one does.
  for (const s of [seen, scene(), seen]) expect(thunder.step(s)).toEqual([]);
  thunder.rainOnMountain('rising');
  expect(thunder.step(seen)).toEqual([]);
  thunder.rainOnMountain('raining');
  expect(thunder.step(seen)).toHaveLength(1);

  // Too late once the river rises.
  thunder.rainOnMountain('raining');
  thunder.rainOnMountain('rising');
  expect(thunder.step(seen)).toEqual([]);
  // A storm has its own, also before its first strike.
  for (const over of [{ wind: 1.5 }, { strike: { ...strike, since: 9 } }]) {
    thunder.rainOnMountain('raining');
    expect(thunder.step({ ...seen, ...over })).toEqual([]);
    expect(thunder.step(seen)).toEqual([]);
  }
});

it('cracks close by, and mutters softly from beyond', () => {
  const [near, middle, far] = [0, 0.5, 1].map((at, id) => thunder.step(storm({ id, far: at }))[0]!);
  // The takes of shots.ts: closer, a few kilometers off, beyond the mountain.
  expect([near, middle, far].map((peal) => peal!.take! % 3)).toEqual([1, 0, 2]);
  // The next strike as close by cracks in another way.
  const [one, two] = [6, 7].map((id) => new Thunder().step(storm({ id, far: 0 }))[0]!.take);
  expect([one, two].map((take) => take! % 3)).toEqual([1, 1]);
  expect(one).not.toBe(two);
  expect(near!.level.gain).toBeGreaterThan(middle!.level.gain);
  expect(middle!.level.gain).toBeGreaterThan(far!.level.gain);
  expect(near!.level.near).toBeGreaterThan(far!.level.near!);
});

it('sets off the dogs in the yards around once it has rolled in', () => {
  const answer = (over: Partial<Surroundings> = {}, far = 0) => {
    const heard = new Thunder();
    heard.step(storm({ far }, over));
    expect(heard.step(storm({ far, since: 4.9 }, over))).toEqual([]);
    const dogs = heard.step(storm({ far, since: 5.1 }, over));
    expect(heard.step(storm({ far, since: 5.3 }, over))).toEqual([]);
    return dogs;
  };
  const dogs = answer();
  expect(dogs.length).toBeGreaterThanOrEqual(2);
  expect(dogs.length).toBeLessThanOrEqual(4);
  for (const { name, delay, level } of dogs) {
    expect(name).toBe('bark');
    expect(delay).toBeGreaterThanOrEqual(0.5);
    expect(level.near).toBeLessThanOrEqual(0.5);
  }
  expect(answer({}, 1)[0]!.level.gain).toBeLessThan(dogs[0]!.level.gain);
  expect(answer(ground({ farmland: 1 }))).toEqual([]);
  expect(answer({ zoom: 14 })).toEqual([]);
  expect(answer({ past: true })).toEqual([]);
});

it('lets no dog bark at a thunder that came long ago, while the map or the storm was away', () => {
  expect(thunder.step(storm())).toHaveLength(1);
  for (const since of [30, 30.25]) expect(thunder.step(storm({ since }))).toEqual([]);
});
