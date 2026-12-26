import type { ClosedRoad } from '@atlas/shared';
import { expect, it } from 'vitest';
import { apart } from '../../math';
import type { WildScene } from '../../wildlife/scene';
import { placeAt } from '../../wildlife/frog-testing';
import type { Spot } from '../../fields/land';
import { Way } from '../../fields/way';
import { GROUND } from '../testing';
import { RoadWork, rollerAt } from './index';
import { layRoads } from './layout';
import { frontOn, PAVING } from './paving';
import { outAt, STROLL, Strollers } from './strollers';

const places = (...xs: number[]) => xs.map((x) => placeAt(x, 0));
const ROADS: ClosedRoad[] = [
  { id: 'a', name: 'New Road', line: places(0, 300), wide: 14, made: 'concrete', from: 2021, shut: ['start'] },
  { id: 'b', name: 'New Road', line: places(300, 700), wide: 14, made: 'concrete', from: 2023, shut: ['end'] },
  { id: 'c', name: 'New Road', line: places(780, 900), wide: 14, made: 'earth', from: 2026, shut: ['start', 'end'] },
]; // prettier-ignore
const by = (year: number) => ROADS.filter(({ from = 0 }) => from <= year);
const meters = (at: Spot) => GROUND.meters(at);
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2, rain: 0 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false },
    bounds: [...placeAt(-50, 100), ...placeAt(950, -100)],
    ...over,
  }) as unknown as WildScene;

it('has barriers, a crew and somewhere to walk only where there is a road by then', () => {
  const now = layRoads(ROADS, meters);
  expect(now.ends).toHaveLength(4);
  expect(now.stocks).toHaveLength(1);
  expect(now.walks.map(({ way }) => Math.round(way.length))).toEqual([700]);
  expect(apart(now.site!.end.at, meters(placeAt(900, 0)))).toBeLessThan(1);
  const then = layRoads(by(2023), meters);
  expect(then.ends).toHaveLength(2);
  expect(then.site).toBeUndefined();
  expect(layRoads(by(2022), meters).walks.map(({ way }) => Math.round(way.length))).toEqual([300]); // prettier-ignore
  expect(layRoads([], meters)).toEqual({ ends: [], stocks: [], site: undefined, walks: [] });
});

it('has the roller go up and down without a jump', () => {
  const way = new Way([[0, 0], [120, 0]]); // prettier-ignore
  let before = rollerAt(0, way).pose.at;
  const reached: number[] = [];
  for (let clock = 0.1; clock < 400; clock += 0.1) {
    const { at } = rollerAt(clock, way).pose;
    expect(apart(before, at)).toBeLessThan(0.3);
    reached.push((before = at)[0]);
  }
  expect(Math.min(...reached)).toBeCloseTo(26, 0);
  expect(Math.max(...reached)).toBeCloseTo(74, 0);
});

it('has people out on the new concrete mornings and evenings, between its barriers', () => {
  const { walks } = layRoads(ROADS, meters);
  const strollers = new Strollers();
  const many = (minutes: number, rain = 0) => {
    let sum = 0;
    for (let i = 0; i < 20; i++) sum += strollers.on(walks, 5000 + 997 * i, minutes, rain).length;
    return sum;
  };
  expect(outAt(2 * 60)).toBe(0);
  expect(many(2 * 60)).toBe(0);
  expect(many(17 * 60)).toBeGreaterThan(3 * many(11 * 60));
  expect(many(17 * 60, 0.5)).toBeLessThan(many(17 * 60) / 2);
  const [from, to] = [meters(placeAt(0, 0))[0], meters(placeAt(700, 0))[0]];
  let before = new Map<number, Spot>();
  for (let time = 0; time < 300; time += 0.5) {
    const now = strollers.on(walks, time, 17 * 60 + time / 60, 0);
    for (const { id, at, pace } of now) {
      expect(at[0]).toBeGreaterThan(from + STROLL.turns - 0.1);
      expect(at[0]).toBeLessThan(to - STROLL.turns + 0.1);
      const last = before.get(id);
      if (last) expect(apart(last, at)).toBeLessThan(pace * 0.5 + 0.01);
    }
    before = new Map(now.map(({ id, at }) => [id, at]));
  }
});

it('works by day, rests at night and in a storm, and waves back', () => {
  const all = new RoadWork(ROADS, GROUND);
  const added = (over?: Partial<WildScene>) => all.update(scene(over)).added ?? [];
  const crew = (over?: Partial<WildScene>) =>
    added(over).filter(({ people }) => people?.[0]?.kind === 'crew');
  const roller = (over?: Partial<WildScene>) =>
    added(over).find(({ vehicle }) => vehicle === 'roller');
  expect(crew()).toHaveLength(4);
  expect(crew({ minutes: 1300 })).toHaveLength(0);
  expect(crew({ storm: true })).toHaveLength(0);
  expect(roller({ minutes: 1300 })).toMatchObject({ parked: true });
  expect(added().filter(({ works }) => works?.kind === 'barrier')).toHaveLength(8);
  expect(added({ wide: 9 })).toEqual([]);
  const [first] = crew();
  all.poke([first!.lng, first!.lat]);
  expect(crew({ time: 5000.1 })[0]!.emoji).toMatchObject({ mood: 'wave', poke: true });
  expect(crew({ time: 5004 })[0]!.emoji?.poke).toBeUndefined();
});

it('lets nobody vanish on their way at an hour that was picked', () => {
  const { walks } = layRoads([{ ...ROADS[0]!, line: places(0, 1480) }], meters);
  const strollers = new Strollers();
  const ends = [meters(placeAt(0, 0))[0], meters(placeAt(1480, 0))[0]];
  let before = new Map<number, Spot>();
  for (let time = 0; time < 3600; time += 2) {
    const now = new Map(strollers.on(walks, time, 16.5 * 60, 0, true).map(({ id, at }) => [id, at])); // prettier-ignore
    for (const [id, at] of [...before, ...now])
      if (time && now.has(id) !== before.has(id))
        expect(Math.min(...ends.map((end) => Math.abs(end - at[0])))).toBeLessThan(15);
    before = now;
  }
});

it('has those who pour go along with the concrete, day by day, and nobody once it is done', () => {
  const road: ClosedRoad = { ...ROADS[2]!, line: places(0, 600), paving: { since: 100, pace: 10 } };
  expect(frontOn(road.paving!, 99)).toBeUndefined();
  expect(frontOn(road.paving!, undefined)).toBeUndefined();
  expect(frontOn(road.paving!, 110)).toBe(105);
  const on = (day: number | undefined, over?: Partial<WildScene>) =>
    new RoadWork([road], GROUND, () => day, 1).update(scene(over)).added ?? [];
  const truck = (day: number, over?: Partial<WildScene>) =>
    on(day, over).find(({ vehicle }) => vehicle === 'mixertruck');
  // From its last point back.
  const x = ({ lng, lat }: { lng: number; lat: number }) => meters([lng, lat])[0] - meters(placeAt(0, 0))[0]; // prettier-ignore
  expect(x(truck(110)!)).toBeCloseTo(600 - 105 - PAVING.truck[0], 0);
  expect(x(truck(120)!)).toBeCloseTo(600 - 205 - PAVING.truck[0], 0);
  expect(on(110).filter(({ people }) => people?.[0]?.kind === 'crew')).toHaveLength(5);
  expect(on(110).some(({ vehicle }) => vehicle === 'roller')).toBe(true);
  expect(truck(110, { rain: 0.6 })).toBeUndefined();
  expect(truck(110, { minutes: 1300 })).toBeUndefined();
  for (const day of [undefined, 90, 300])
    expect(on(day).every(({ works }) => works?.kind === 'barrier')).toBe(true);
});
