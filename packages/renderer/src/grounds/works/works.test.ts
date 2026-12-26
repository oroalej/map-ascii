import type { Works } from '@atlas/shared';
import { expect, it } from 'vitest';
import { tileAround, Uprights } from '../../drawings/upright';
import { HERE, placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { Paint } from '../../life/vehicles';
import { GROUND } from '../testing';
import { AtWorks } from '.';
import { WORKS_PICTURES, type WorksPicture } from './pictures';
import { placesOf, raiseWorks, type Detail } from './raise';
import { Steam, STEAM } from './steam';

type Thing = Works['things'][number];
const thing = (kind: Thing['kind'], x: number, y: number, more: Partial<Thing> = {}): Thing => ({
  ...{ kind, at: [...placeAt(x, y), 0], long: 3, wide: 2, high: 2, on: 0 },
  ...more,
});
const FANS = thing('fan', 0, 0, { to: placeAt(60, 0), many: 7, on: 6 });
const BARN: Works = {
  id: 'barn',
  things: [FANS, thing('silo', 20, 20), thing('lamp', 40, 20)],
  round: [placeAt(0, 10), placeAt(40, 10), placeAt(40, 30), placeAt(0, 30)],
  parked: [{ craft: 'truck', at: [...placeAt(20, 30), 0], paint: 'red' }],
  hours: [6, 18],
};
const FACTORY: Works = {
  ...{ id: 'factory', parked: [], hours: [6, 20] },
  things: [thing('vent', 0, 0, { on: 10 }), thing('crates', 20, 0)],
};
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false, wet: 0, rain: 0, sunAltitude: 40 },
    bounds: [...placeAt(-50, 150), ...placeAt(150, -50)],
    wind: { strength: 0.5, dir: [1, 0] },
    ...over,
  }) as unknown as WildScene;
const raised = (works: Works, detail: Detail) => {
  const list = new Uprights<WorksPicture>(WORKS_PICTURES);
  list.begin(tileAround({ lng: HERE[0], lat: HERE[1] }));
  raiseWorks(list, works, GROUND, detail);
  return list.length;
};

it('has a row of so many from end to end', () => {
  const spots = placesOf(FANS, GROUND);
  expect(spots).toHaveLength(7);
  expect(spots[6]![0] - spots[0]![0]).toBeCloseTo(60, 0);
  expect(placesOf(thing('silo', 1, 1), GROUND)).toHaveLength(1);
});

it('draws fans and vents only from close by, and no lamp, which the tiles have', () => {
  for (const one of [BARN, FACTORY]) {
    expect(raised(one, 'far')).toBeGreaterThan(0);
    expect(raised(one, 'plain')).toBeGreaterThan(raised(one, 'far'));
    expect(raised(one, 'close')).toBeGreaterThanOrEqual(raised(one, 'plain'));
  }
  expect(raised({ ...BARN, things: [thing('lamp', 0, 0)] }, 'close')).toBe(0);
});

it('has somebody go round it by day, and a truck there at any hour', () => {
  const all = new AtWorks([BARN], GROUND);
  const labels = (over?: Partial<WildScene>) => all.update(scene(over)).added?.map(({ fieldLabel }) => fieldLabel); // prettier-ignore
  expect(labels()).toEqual(['Truck, parked (simulated)', 'Worker (simulated)']);
  for (const over of [{ minutes: 1300 }, { storm: true }])
    expect(labels(over)).toEqual(['Truck, parked (simulated)']);
  expect(labels({ wide: 9 })).toBeUndefined();
  expect(labels({ bounds: [0, 0, 1, 1] })).toEqual([]);
  const [truck, worker] = all.update(scene()).added!;
  expect(truck!.paint).toBe(Paint.red);
  all.poke([worker!.lng, worker!.lat]);
  all.update(scene({ time: 5000.1 }));
  expect(all.update(scene({ time: 5000.2 })).added![1]!.emoji).toMatchObject({ mood: 'wave' });
});

it('hums where its fans are, by day and night, and steams only while they work', () => {
  const all = new AtWorks([BARN, FACTORY], GROUND);
  const at = (over?: Partial<WildScene>) => {
    all.clear();
    const { touches = [] } = all.update(scene(over));
    return [all.places.map(({ kind }) => kind), touches.length];
  };
  expect(at()).toEqual([['fans', 'fans'], 1]);
  expect(at({ minutes: 1300 })).toEqual([['fans'], 0]);
  expect(at({ wide: 9 })).toEqual([['fans', 'fans'], 0]);
});

it('has its steam go the way of the wind, thin out, and be gone once nobody works', () => {
  const steam = new Steam([[0, 0]], 1);
  const wind = { strength: 0.5, dir: [1, 0] } as unknown as NonNullable<WildScene['wind']>;
  steam.goes(undefined, true, { wind }, HERE);
  const heads = steam.heads([0, 0]);
  expect(heads.length).toBeGreaterThan(5);
  expect(heads.length).toBeLessThanOrEqual(Math.ceil(STEAM.life / STEAM.every) + 1);
  const [oldest, newest] = [heads[0]!, heads.at(-1)!];
  expect(oldest.x).toBeGreaterThan(newest.x + 2);
  expect(oldest.size).toBeGreaterThan(newest.size);
  expect(oldest.dense).toBeLessThan(newest.dense);
  for (let i = 0; i < 90; i++) steam.goes(0.1, false, { wind }, HERE);
  expect(steam.any).toBe(false);
});
