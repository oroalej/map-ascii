import { tileToLngLat } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { ChurchBells } from './church-bells';
import { leanOf } from './touch/bell';

const tile = { z: 16, x: 55192, y: 30266 };
const church = (id: string) => ({ id, anchor: { x: 100, y: 100 }, height: 12 });
const tiles = (...ids: string[]) => [{ tile, life: { roofs: { items: ids.map(church) } } }];
const [lng, lat] = tileToLngLat(tile, { x: 100, y: 100 });
const around = (east: number) =>
  [lng + east - 0.002, lat - 0.002, lng + east + 0.002, lat + 0.002] as const;
const VIEW = around(0);
const noon = { minutes: 12 * 60, weekday: 1 };
const worship = [{ weekdays: [1], times: ['17:30'] }];
const belfry = (feel = vi.fn()) =>
  new ChurchBells(['a', 'b'], { angelus: ['12:00'], worship }, feel);

it('swings the bell over each listed church once, also over one that comes into reach later', () => {
  const bells = belfry();
  bells.step({ ...noon, minutes: 11 * 60 }, 0, false);
  expect([bells.ringing, bells.swings(tiles('a'), VIEW, 0, 2)]).toEqual([undefined, []]);
  bells.step(noon, 1000, false);
  expect(bells.ringing).toMatchObject({ at: 1500 });
  const [first, ...more] = bells.swings(tiles('a', 'house'), VIEW, 1000, 2);
  expect(more).toEqual([]);
  expect(first!.key).toBe('building/a');
  // Later on there is so much less of it to see.
  const [late] = bells.swings(tiles('a', 'b'), VIEW, 11_000, 2);
  expect(late!.key).toBe('building/b');
  expect(late!.seconds).toBeLessThan(first!.seconds - 8);
  expect(bells.swings(tiles('a', 'b'), VIEW, 12_000, 2)).toEqual([]);
});

it('leaves a church out of view alone until it comes into view, and looks through a tile once', () => {
  const feel = vi.fn();
  const bells = belfry(feel);
  bells.step(noon, 0, false);
  const [{ life }] = tiles('house', 'a') as [ReturnType<typeof tiles>[number]];
  const { items } = life.roofs;
  const read = vi.fn(() => items);
  Object.defineProperty(life.roofs, 'items', { get: read });
  expect(bells.swings([{ tile, life }], around(0.01), 1000, 2)).toEqual([]);
  expect(feel).not.toHaveBeenCalled();
  expect(bells.swings([{ tile, life }], VIEW, 2000, 2)).toHaveLength(1);
  expect(read).toHaveBeenCalledTimes(1);
});

it('has the people near it pray at each part of the Angelus, and hurry to Mass as the bells call', () => {
  const moods = (minutes: number) => {
    const feel = vi.fn();
    const bells = belfry(feel);
    bells.step({ ...noon, minutes }, 0, false);
    for (let now = 0; now < 30_000; now += 1000) bells.swings(tiles('a'), VIEW, now, 2);
    return feel.mock.calls.map((call: unknown[]) => call[1]);
  };
  expect(moods(12 * 60)).toEqual([['pray'], ['pray'], ['pray']]);
  expect(moods(17.5 * 60)).toEqual(Array(3).fill(['rushing', 'pray', 'rushing']));
});

it('rings a held clock once, and not while the map shows another time', () => {
  const bells = belfry();
  bells.step(noon, 0, false);
  bells.step(noon, 60_000, false);
  expect(bells.ringing).toBeUndefined();
  bells.step({ ...noon, minutes: 13 * 60 }, 61_000, false);
  bells.step(noon, 70_000, true);
  expect(bells.ringing).toBeUndefined();
  bells.step(noon, 80_000, false);
  expect(bells.ringing).toBeDefined();
});

it('is all the way out to one side at each stroke, and hangs still in a pause, without a jump', () => {
  const strokes = [0.5, 2.7, 7.3];
  expect(strokes.map((at) => leanOf(at, strokes))).toEqual([1, -1, 1]);
  expect(Math.abs(leanOf(5, strokes))).toBe(0);
  expect(leanOf(20, strokes)).toBe(0);
  for (let age = 0; age < 12; age += 0.02)
    expect(Math.abs(leanOf(age + 0.02, strokes) - leanOf(age, strokes))).toBeLessThan(0.1);
});
