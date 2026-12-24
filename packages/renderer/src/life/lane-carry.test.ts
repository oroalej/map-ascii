import { expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, type Mover } from './simulate';
import { worldTiles } from './testing/scenarios';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const p = (x: number, y = 0) => ({ x: 1000 + x * pm, y: 2000 + y * pm });

function road(builder: LifeBuilder) {
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'road', tile, life: builder.finish() }]);
  const life = worldTiles(world).get('road')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.pending.length = life.scenes.sites.length = 0;
  (life as unknown as { rushRng: () => number }).rushRng = () => 1;
  return { world, life };
}

const mover = (over: Partial<Mover>): Mover => ({
  kind: 'vehicle',
  vehicle: 'car',
  line: 0,
  from: 0,
  dir: 1,
  d: 0,
  x: 0,
  y: 0,
  hx: 1,
  hy: 0,
  speed: 4 * pm,
  v: 4 * pm,
  lane: 0,
  paint: 0,
  pause: 0,
  rank: 0.3,
  ...over,
});

it('eases off the last road’s bend in time for what stands beside the next one', () => {
  const box = (x0: number, x1: number, y0: number, y1: number) => [
    [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1), p(x0, y0)],
  ];
  const b = new LifeBuilder();
  b.line([p(0), p(100)], LifeLine.roadMinor, 8, 1);
  b.line([p(100), p(200)], LifeLine.roadMinor, 8, 1);
  // One takes the right side as the first road ends, the next the left just past the joint.
  b.area('blocked', box(80, 98, 0.8, 5));
  b.area('blocked', box(107, 115, -5, -0.6));
  const { world, life } = road(b);
  const m = mover({ vehicle: 'tricycle', d: 50 * pm, ...p(50) });
  life.movers.push(m);
  let stood = 0;
  for (let i = 0; i < 400 && m.x < p(130).x; i++) {
    world.step(0.1, undefined, 21);
    if (m.v! < 0.1 * pm) stood += 0.1;
  }
  expect(m.x).toBeGreaterThan(p(130).x);
  expect(stood).toBeLessThan(2);
});

it('follows a leader round a sharp corner by the road between them', () => {
  const b = new LifeBuilder();
  b.line([p(0), p(100)], LifeLine.roadMinor, 8, 1);
  b.line([p(100), p(100, 100)], LifeLine.roadMinor, 8, 1);
  const { world, life } = road(b);
  const follower = mover({ d: 80 * pm, ...p(80), v: 0 });
  // It stands well past the corner, moved over in its lane.
  const leader = mover({ line: 1, from: 2, d: 45 * pm, ...p(100, 45), hx: 0, hy: 1, speed: 0, v: 0, roadShift: -0.5, came: 1 }); // prettier-ignore
  follower.next = 2;
  life.movers.push(follower, leader);
  for (let i = 0; i < 150; i++) world.step(0.1, undefined, 21);
  expect(follower.line).toBe(1);
});
