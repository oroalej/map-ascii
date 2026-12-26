import { expect, it } from 'vitest';
import { activityLevels } from './config';
import { LifeWorld, type Mover } from './simulate';
import {
  driver,
  place,
  spot,
  stepStreet,
  streetGeometry,
  streetWorld,
} from './testing/narrow-street';
import { seedSignalizedCrossing, signalizedCrossingEntry } from './testing/signalized-crossing';

const levels = activityLevels(1),
  center = place(0);
/** Out at the full quality only. */
const rank = 0.5 * levels.vehicle;
const shown = (world: LifeWorld, crowd: number, zoom = 18) =>
  world.visible(zoom, levels, center, undefined, undefined, crowd);
const standing = (m: Mover, x: number, y = 0, more: Partial<Mover> = {}): Mover => {
  const { vehicle: _, ...rest } = m;
  return {
    ...rest,
    kind: 'person',
    ...spot(x, y),
    speed: 0,
    v: 0,
    group: [{ figure: 'adult', shirt: 3, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 }],
    ...more,
  };
};
const street = () => streetWorld(streetGeometry({ width: 8, ends: [-200, 200] }));

it('takes a vehicle away that would show up on top of somebody, before it is ever seen', () => {
  const { world, life } = street(),
    car = driver(life, 'car', 0, 1, 9, { rank }),
    clear = driver(life, 'car', 60, 1, 9, { rank }),
    walker = standing(car, 0, 2, { rank: 0 });
  life.movers.push(car, clear, walker);
  expect(shown(world, 0.3)).toHaveLength(1);
  stepStreet(world);
  // The worker takes a step first, and then asks who shows.
  expect(
    shown(world, 1)
      .map((a) => a.kind)
      .sort(),
  ).toEqual(['person', 'vehicle']);
  expect(life.movers).toEqual([clear, walker]);
});

it('leaves nobody in a vehicle that drove through while people did not show', () => {
  const { world, life } = street(),
    car = driver(life, 'car', 0, 1, 9),
    [under, beside] = [0, 4].map((x) => standing(car, x, x ? 6 : 2, { rank: 0 }));
  life.movers.push(car, under!, beside!);
  expect(shown(world, 1, 16.9).map((a) => a.kind)).toEqual(['vehicle']);
  shown(world, 1, 18);
  expect(life.movers).toEqual([car, beside]);
});

it('lets whoever waits at a light go once those before them are out no longer', () => {
  const world = new LifeWorld();
  const entry = signalizedCrossingEntry();
  world.sync([entry]);
  const { life, m } = seedSignalizedCrossing(world),
    walk = (lateral: number, of: number): Mover => ({
      ...m,
      rank: of,
      group: [{ ...m.group![0]!, lateral }],
    }),
    first = walk(1.2, 0.9 * levels.person),
    second = walk(-1.2, 0);
  life.movers.splice(0, Infinity, first, second);
  let slots = 0;
  const step = (crowd: number) => {
    world.visible(18, levels, center, undefined, undefined, crowd);
    world.step(0.1, undefined, 18, undefined, undefined, { minutes: 720, rain: 0 });
    slots = world.crossingReservations.snapshot().claims.length;
  };
  for (let i = 0; i < 200 && slots < 2; i++) step(1);
  expect(slots).toBe(2);
  for (let i = 0; i < 600 && second.y < 2000; i++) step(0.3);
  expect(second.y).toBeGreaterThan(2000);
});
