import { expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import type { JunctionTable } from './junctions';
import { LifeWorld, type Mover } from './simulate';
import { worldTiles } from './testing/scenarios';
import { metersPerUnit } from '../raster/geometry';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const node = { x: 2000, y: 2000 };
const west = [-1, 0],
  east = [1, 0],
  north = [0, -1],
  south = [0, 1];

/** Arms of 100 m that meet at one node, each drawn towards it. */
function crossing(arms: number[][], beside?: (b: LifeBuilder) => void, width = 6) {
  const b = new LifeBuilder();
  for (const [x, y] of arms)
    b.line(
      [{ x: node.x + x! * 100 * pm, y: node.y + y! * 100 * pm }, node],
      LifeLine.roadMajor,
      width,
    );
  beside?.(b);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'crossing', tile, life: b.finish() }]);
  const life = worldTiles(world).get('crossing')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  const table = (world as unknown as { junctions: JunctionTable }).junctions;
  const inBox = (m: Mover) => [...table.holds(m)].some((r) => r.inside);
  /** A car `before` metres short of the node on an arm; `exit` is the line end code it takes. */
  const add = (line: number, before: number, exit?: number) => {
    const [x, y] = arms[line]! as [number, number];
    const m: Mover = {
      kind: 'vehicle',
      vehicle: 'car',
      line,
      from: life.geo.starts[line]!,
      dir: 1,
      d: (100 - before) * pm,
      x: node.x + x * before * pm,
      y: node.y + y * before * pm,
      hx: -x,
      hy: -y,
      speed: 5 * pm,
      v: 0,
      lane: 0,
      paint: 0,
      pause: 0,
      rank: 0,
      next: exit,
      routing:
        exit === undefined
          ? undefined
          : {
              seed: 1,
              turns: 0,
              plan: { line, dir: 1, vertex: life.geo.starts[line + 1]! - 1, exit, radius: 3 },
            },
    };
    life.movers.push(m);
    return m;
  };
  const step = () =>
    world.step(1 / 30, undefined, 17, undefined, undefined, { rain: 0, minutes: 720 }, 2.9);
  const metres = (m: Mover) => Math.hypot(m.x - node.x, m.y - node.y) / pm;
  return { life, table, inBox, add, step, metres };
}

it('releases a junction whose exit bends off right behind it', () => {
  const { table, inBox, add, step, metres } = crossing([west, east, south], (b) =>
    b.line(
      [
        { x: node.x, y: node.y },
        { x: node.x, y: node.y - 5 * pm },
        { x: node.x + 100 * pm, y: node.y - 5 * pm },
      ],
      LifeLine.roadMajor,
      6,
    ),
  );
  const m = add(0, 12, 6);
  let entered = false;
  for (let frame = 0; frame < 30 * 30 && metres(m) < 40; frame++) {
    step();
    entered ||= inBox(m);
  }
  expect(entered).toBe(true);
  expect(metres(m)).toBeGreaterThanOrEqual(40);
  expect([...table.holds(m)]).toEqual([]);
});

it('has a car that was put between the stop and the box wait for its turn', () => {
  const { inBox, add, step, metres } = crossing([west, east, north, south]);
  const cars = [add(0, 6.8), add(3, 6.8)];
  step();
  expect(cars.map((m) => inBox(m))).toEqual([false, false]);
  const through = new Set<Mover>();
  for (let frame = 0; frame < 25 * 30; frame++) {
    step();
    expect(cars.filter((m) => inBox(m)).length).toBeLessThan(2);
    for (const m of cars) if (m.dir === -1 && metres(m) > 15) through.add(m);
  }
  expect(through.size).toBe(2);
});

it('backs up a car that waits in the way of one that leaves the junction', () => {
  const { table, inBox, add, step, metres } = crossing([west, east, north, south], undefined, 3.2);
  const leaving = add(3, 1, 3),
    waiting = add(1, 7.7, 1);
  step();
  expect(inBox(leaving)).toBe(true);
  // Well before either of them gives up and turns round.
  for (let frame = 0; frame < 20 * 30 && inBox(leaving); frame++) step();
  expect([...table.holds(leaving)]).toEqual([]);
  expect(leaving.line).toBe(1);
  expect(metres(waiting)).toBeGreaterThan(9);
  expect(waiting.dir).toBe(1);
});

it('leaves a car far behind alone when the one that waits has no room to back into', () => {
  const { life, inBox, add, step, metres } = crossing([west, east, north, south], undefined, 3.2);
  const leaving = add(3, 1, 3),
    waiting = add(1, 6.6, 1),
    coming = add(1, 90, 1);
  const wall = { x: node.x + 11.5 * pm, y: node.y, hx: -1, hy: 0, vehicle: 'car', paint: 0 };
  life.parked.push(wall as (typeof life.parked)[number]);
  for (let frame = 0; frame < 9 * 30; frame++) step();
  expect(inBox(leaving)).toBe(true);
  expect(metres(waiting)).toBeLessThan(7.5);
  expect(metres(coming)).toBeLessThan(55);
});

it('does not call back a car that drives away from the junction', () => {
  const { inBox, add, step } = crossing([west, east, north, south], undefined, 3.2);
  const leaving = add(3, 3, 3),
    away = add(1, 5);
  Object.assign(away, { from: away.from + 1, dir: -1, d: 5 * pm, hx: 1, speed: 0.2 * pm });
  for (let frame = 0; frame < 10 * 30; frame++) {
    leaving.guardWait = 2;
    step();
    expect(away.roadBackoff).toBeUndefined();
  }
  expect(inBox(leaving)).toBe(true);
});
