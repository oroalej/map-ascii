import { expect, it } from 'vitest';
import { LifeLine } from './geometry';
import { LifeWorld, type Mover } from './simulate';
import { continuityMover, continuityTile, left } from './testing/continuity';

// A slow queue that a rider passes: it reaches the end well before the truck, or level with it.
it.each([
  [45, 85],
  [18, 50],
])('everyone turns round at a dead end, a truck %i m and a rider %i m from it', (at, behind) => {
  const entry = continuityTile(left, LifeLine.roadMajor);
  // One lane each way: with two it takes the other one.
  entry.life.widths[0] = 9.6;
  // The road ends inside the tile, with nothing to turn into.
  entry.life.coords[2] = 3000;
  const world = new LifeWorld();
  world.sync([entry]);
  const life = world.resident(entry.key)!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.scenes.sites.length = 0;
  const { perMeter } = life;
  const add = (vehicle: Mover['vehicle'], fromEnd: number, speed: number) => {
    const m = continuityMover(life, 3000 - fromEnd * perMeter);
    Object.assign(m, { vehicle, speed: speed * perMeter, v: 0, lane: 0.9 });
    life.movers.push(m);
    return m;
  };
  const truck = add('truck', at, 1.2);
  const cars = [add('car', at + 11, 1.2), add('car', at + 18, 1.2)];
  const rider = add('motorcycle', behind, 8);

  let passed = false;
  const back = new Set<Mover>();
  for (let i = 0; i < 160 * 15; i++) {
    world.step(1 / 15, undefined, 17);
    passed ||= rider.maneuver?.kind === 'filter';
    for (const m of life.movers) if (m.dir === -1) back.add(m);
  }
  expect(passed).toBe(true);
  expect(back).toEqual(new Set([truck, ...cars, rider]));
});

it('those in two lanes turn round at a dead end one after the other', () => {
  const entry = continuityTile(left, LifeLine.roadMajor);
  entry.life.widths[0] = 12;
  entry.life.coords[2] = 3000;
  const world = new LifeWorld();
  world.sync([entry]);
  const life = world.resident(entry.key)!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.scenes.sites.length = 0;
  const queue = [30, 30, 40, 40, 50, 50].map((at, i) => {
    const m = continuityMover(life, 3000 - at * life.perMeter),
      chosenLane = i % 2 ? 0.25 : 0.75;
    Object.assign(m, { vehicle: 'jeepney', speed: 8 * life.perMeter, v: 0, lane: 0.9, chosenLane });
    life.movers.push(m);
    return m;
  });
  const back = new Set<Mover>();
  for (let i = 0; i < 80 * 15; i++) {
    world.step(1 / 15, undefined, 17);
    for (const m of queue) if (m.dir === -1) back.add(m);
  }
  expect(back.size).toBe(queue.length);
});
