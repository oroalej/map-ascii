import type { Works } from '@atlas/shared';
import { expect, it } from 'vitest';
import { tileAround, UPRIGHT_STRIDE, Uprights } from '../../drawings/upright';
import { Moves } from '../../shaders/drawings/streets';
import { KINDS, Upright } from '../../shaders/drawings/upright';
import { HERE, placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import type { VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import { GROUND } from '../testing';
import { AtWorks } from '.';
import { WORKS_PICTURES, type WorksPicture } from './pictures';
import { placesOf, raiseWorks } from './raise';
import { Hauler } from './haul';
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
  things: [thing('vent', 0, 0, { on: 10 }), thing('fan', 10, 0, { on: 10 }), thing('crates', 20, 0)], // prettier-ignore
};
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false, wet: 0, rain: 0, sunAltitude: 40 },
    bounds: [...placeAt(-50, 150), ...placeAt(150, -50)],
    wind: { strength: 0.5, dir: [1, 0] },
    ...over,
  }) as unknown as WildScene;
const listOf = (works: Works, detail: 'far' | 'near', runs = true) => {
  const list = new Uprights<WorksPicture>(WORKS_PICTURES);
  list.begin(tileAround({ lng: HERE[0], lat: HERE[1] }));
  raiseWorks(list, works, GROUND, { afar: detail === 'far', runs });
  return list;
};
const raised = (...of: Parameters<typeof listOf>) => listOf(...of).length;
/** How many of its pictures move: the fourth number of a stamp's record says so. */
const moving = (works: Works, runs: boolean) => {
  const { list, length } = listOf(works, 'near', runs);
  return Array.from({ length: length / UPRIGHT_STRIDE }, (_, i) => i * UPRIGHT_STRIDE)
    .filter((i) => list[i + 9]! % KINDS === Upright.stamp && list[i + 3] === Moves.spins).length; // prettier-ignore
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
    expect(raised(one, 'near')).toBeGreaterThan(raised(one, 'far'));
  }
  expect(raised({ ...BARN, things: [thing('lamp', 0, 0)] }, 'near')).toBe(0);
});

const YARD: Works = {
  ...{ id: 'yard', parked: [], hours: [6, 18] },
  things: [
    { ...thing('heap', 0, 40), long: 20, wide: 14, high: 5 },
    { ...thing('belt', 20, 20), to: placeAt(4, 38), wide: 1, on: 2, high: 7 },
    { ...thing('bin', 22, 18), long: 4, wide: 4, high: 3 },
  ],
  haul: {
    digger: [...placeAt(60, 12), -Math.PI / 2],
    heap: placeAt(60, 21),
    there: [placeAt(60, 5), placeAt(40, 5), placeAt(25, 5)],
    home: [placeAt(33, 5), placeAt(25, 5), placeAt(25, -10), placeAt(80, -10), placeAt(80, 5), placeAt(60, 5)], // prettier-ignore
  },
};

it('has a heap that is there from afar, and belts only from close by, which stand by night', () => {
  const heap = { ...YARD, things: [YARD.things[0]!] };
  // A round one has as many sides; along a ridge there are two more.
  expect(raised(heap, 'far') - raised({ ...YARD, things: [{ ...YARD.things[0]!, long: 14 }] }, 'far')).toBe(2 * UPRIGHT_STRIDE); // prettier-ignore
  const belt = { ...YARD, things: [YARD.things[1]!] };
  expect(raised(belt, 'far')).toBe(0);
  expect(moving(belt, true)).toBeGreaterThan(5);
  expect(moving(belt, false)).toBe(0);
  const all = new AtWorks([YARD], GROUND);
  all.update(scene());
  expect(all.places).toHaveLength(1);
  all.update(scene({ minutes: 1300 }));
  expect(all.places).toEqual([]);
});

it('loads its dump truck, which tips the load elsewhere and comes back for another', () => {
  const haul = new Hauler(YARD.haul!, GROUND, 3);
  const seen: string[] = [];
  let [ways, laden] = [0, 0];
  let before = haul.pose;
  for (let i = 0; i < 6000 && ways < 2; i++) {
    haul.step(0.1, true);
    const [truck, digger] = haul.agents(i / 10) as [VisibleAgent, VisibleAgent];
    if (seen.at(-1) !== haul.part) {
      seen.push(haul.part);
      if (haul.part === 'waits') ways++;
      if (haul.part === 'there') expect(truck.hauls).toBe('gravel');
      if (haul.part === 'home') expect(truck.hauls).toBeUndefined();
    }
    if (truck.tips) laden++;
    expect(digger.vehicle).toBe('excavator');
    // It never jumps, and turns no faster than a truck does.
    const { at, way } = haul.pose;
    expect(Math.hypot(at[0] - before.at[0], at[1] - before.at[1])).toBeLessThan(0.5);
    expect(way[0] * before.way[0] + way[1] * before.way[1]).toBeGreaterThan(0.9);
    before = haul.pose;
  }
  expect(seen.slice(0, 6)).toEqual(['waits', 'there', 'backs', 'tips', 'home', 'waits']);
  expect(laden).toBeGreaterThan(40);
  // At night it stays where it is loaded.
  while (haul.part !== 'waits') haul.step(0.1, false);
  for (let i = 0; i < 600; i++) haul.step(0.1, false);
  expect(haul.part).toBe('waits');
  expect(haul.agents(0)[1]!.parked).toBe(true);
  expect(haul.wave(haul.pose.at, 5)).toBe(true);
  expect(haul.agents(6)[0]!.emoji).toMatchObject({ mood: 'wave' });
  expect(haul.agents(9)[0]!.emoji).toBeUndefined();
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
  expect(at()).toEqual([['fans', 'fans', 'fans'], 1]);
  // Of the factory only its vent rests.
  expect(at({ minutes: 1300 })).toEqual([['fans', 'fans'], 0]);
  expect(at({ wide: 9 })).toEqual([['fans', 'fans', 'fans'], 0]);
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
