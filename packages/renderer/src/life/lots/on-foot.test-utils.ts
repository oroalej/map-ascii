import type { DialogueChoice } from '@atlas/shared';
import { metersPerUnit } from '../../raster/tile-space';
import type { Pose } from '../curves';
import { LifeBuilder, LifeLine } from '../geometry';
import type { Point } from '../occupancy';
import { TileLife } from '../simulate';
import { planLots } from './plan';
import type { Bay, Lot, LotCar, LotTalk, LotWorld, Mover } from './types';

const tile = { z: 16, x: 55192, y: 30266 };
export const perMeter = 1 / metersPerUnit(tile);
/** In m from the corner of the tile. */
export const at = (x: number, y: number): Point => ({ x: x * perMeter, y: y * perMeter });
const box = (x: number, y: number, w: number, h: number) => [
  ...[at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h), at(x, y)],
];

/**
 * The lot of a mall: an aisle from west to east at y = 115 m, with a row of bays on each side of it and
 * the mall to the north, `near` its bays or across a walk, and a `wall` wherever the test wants one.
 */
export function mall(near = false, wall?: readonly Point[]): { life: TileLife; lot: Lot } {
  const b = new LifeBuilder();
  b.line([at(80, 115), at(180, 115)], LifeLine.roadMinor, 6);
  b.area('parking', [box(100, 100, 60, 30)]);
  b.area('blocked', [near ? box(100, 76, 60, 30) : box(100, 62, 60, 34)]);
  if (wall) b.obstacle(wall, false);
  const life = new TileLife(tile, b.finish(), 7);
  life.movers.length = life.parked.length = 0;
  const [planned] = planLots(life).lots;
  const lot: Lot = { ...planned!, kind: 'mall' };
  life.lots = { plan: { lots: [lot] }, limit: () => undefined, waits: () => false };
  return { life, lot };
}

/** A world with one tile, whose clock the test turns. */
export function worldOf(life: TileLife, dialogue?: readonly DialogueChoice[]) {
  const talk: LotTalk = { emoji: true, dialogue };
  const world: LotWorld & { now: number } = {
    now: 0,
    tiles: () => [life],
    owns: () => true,
    clock: () => world.now,
    emojiClock: () => world.now,
    levels: () => undefined,
    shown: () => true,
    free: () => true,
    held: () => false,
    takeOff: () => undefined,
    handOver: () => undefined,
    talk: () => talk,
  };
  return world;
}

/** A car in a bay, nose first. */
export function parkIn(life: TileLife, { x, y, hx, hy }: Bay): LotCar {
  const car: LotCar = { x, y, hx, hy, vehicle: 'car', paint: 3, lot: true };
  life.parked.push(car);
  return car;
}
/** A car that the test moves, in m from the corner of the tile. */
export function drive(life: TileLife, pose: Pose) {
  const metric = (p: Pose): Pose => ({ ...at(p.x, p.y), hx: p.hx, hy: p.hy });
  const car: Mover = {
    ...{ kind: 'vehicle', vehicle: 'car', line: 0, dir: 1, from: 0, d: 0, speed: 0, paint: 0 },
    ...{ lane: 0.5, pause: 0, rank: 0 },
    ...metric(pose),
    offRoad: metric(pose),
  };
  life.movers.push(car);
  return { car, to: (p: Pose) => Object.assign(car, metric(p), { offRoad: metric(p) }) };
}

/** How far a place is out of the body of a car, m, along it or beside it; negative inside. */
export function outOf(car: Pose, p: Point): number {
  const x = p.x - car.x,
    y = p.y - car.y;
  return Math.max(Math.abs(x * car.hx + y * car.hy) - 2.2, Math.abs(x * car.hy - y * car.hx) - 0.9);
}
