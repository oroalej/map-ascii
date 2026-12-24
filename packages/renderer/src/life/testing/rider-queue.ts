import { hashString, metersPerUnit, tileToLngLat } from '../../raster/geometry';
import type { SignalLayout } from '@atlas/shared';
import { LifeBuilder, LifeLine, type LifeGeometry } from '../geometry';
import type { VisitorActs } from '../hold';
import { bodiesOverlap } from '../occupancy';
import { trafficState } from '../signals';
import { LifeWorld, type Mover, type TileLife } from '../simulate';
import { stripRing } from '../terrain';
import { VEHICLES, type CraftType } from '../vehicles';
import { junctionTile } from './signal-junction';

export type Street = { width: number; oneway?: boolean };
const pm = 1 / metersPerUnit(junctionTile);
const CENTER = { x: 2048, y: 2048 };
/** Its street from west to east has 20 s of green and 37 s of red. */
const SEED = 15 << 8;
/** From the middle of the junction to the painted stop, m. */
const STOP_M = 13;

/** A crossroads with lights: one street west to east, which the queue is on, and one north to south. */
function crossroads(street: Street, across: Street): LifeGeometry {
  const b = new LifeBuilder(),
    members = [tileToLngLat(junctionTile, CENTER)],
    arms: SignalLayout['arms'] = [];
  for (const [index, [hx, hy]] of (
    [
      [-1, 0],
      [0, 1],
      [1, 0],
      [0, -1],
    ] as const
  ).entries()) {
    const { width, oneway = false } = index % 2 ? across : street,
      // One-way streets run east and north.
      inbound = !oneway || index < 2;
    const end = { x: CENTER.x + hx * 1900, y: CENTER.y + hy * 1900 },
      road = `rider-road:${index}`,
      bearing = ((Math.atan2(-hx, hy) * 180) / Math.PI + 360) % 360;
    b.line(
      [CENTER, end],
      LifeLine.roadMajor,
      width,
      hashString(road),
      oneway ? (index < 2 ? -1 : 1) : 0,
    );
    b.area('carriageway', [stripRing(CENTER, end, (width / 2) * pm)]);
    // The lane it is for: its half of the street, or all of one that is one-way.
    const aside = oneway ? 0 : width / 4;
    arms.push({
      road_id: road,
      junction: members[0]!,
      toward: tileToLngLat(junctionTile, end),
      direction: -1,
      inbound,
      outbound: !oneway || index > 1,
      bearing,
      width,
      group: index % 2 ? 'b' : 'a',
      ...(inbound && {
        stop: tileToLngLat(junctionTile, {
          x: CENTER.x + (hx * STOP_M + hy * aside) * pm,
          y: CENTER.y + (hy * STOP_M - hx * aside) * pm,
        }),
        stop_width: oneway ? width : width / 2,
        stop_bearing: bearing,
      }),
    });
  }
  b.signal(CENTER, 8, 90, 0, true, { members, arms }, { id: 'riders', seed: SEED });
  return b.finish();
}

export type Queued = {
  kind: CraftType;
  /** From its nose to the stop line, m. */
  back: number;
  lane?: number;
  /** m/s. */
  pace?: number;
  v?: number;
  rank?: number;
  /** Where it goes at the lights; straight on by default. */
  turn?: 'left' | 'right';
};

/** Vehicles that come up to lights, with so many seconds of red left, on a street of so many meters. */
export function riderQueue(street: Street, queue: readonly Queued[], left = 25, across = street) {
  const world = new LifeWorld();
  world.sync([{ key: 'riders', tile: junctionTile, life: crossroads(street, across) }]);
  const life = (world as unknown as { tiles: Map<string, TileLife> }).tiles.get('riders')!;
  life.scenes.sites.length = life.gatherers.length = life.parked.length = life.stalls.length = 0;
  const line = (arm: number) => life.geo.lineIds!.indexOf(hashString(`rider-road:${arm}`));
  const movers = queue.map(({ kind, back, lane = 0.5, pace = 8, v = 0, rank, turn }, i): Mover => {
    const away = STOP_M + back + VEHICLES[kind].length / 2;
    return {
      kind: 'vehicle',
      vehicle: kind,
      line: line(0),
      from: life.geo.starts[line(0) + 1]! - 1,
      dir: -1,
      d: 1900 - away * pm,
      x: CENTER.x - away * pm,
      y: CENTER.y,
      hx: 1,
      hy: 0,
      speed: pace * pm,
      v: v * pm,
      paint: 0,
      lane,
      pause: 0,
      rank: rank ?? ((i * 37 + 11) % 97) / 97,
      routing: { seed: 100 + i, turns: 0 },
      next: line(turn === 'left' ? 3 : turn === 'right' ? 1 : 2) * 2,
    };
  });
  life.movers.splice(0, life.movers.length, ...movers);
  const color = (clock: number) => trafficState(SEED, clock, false, world.signalOffsets).a;
  // From where the red has just so long to go.
  const clocks = world as unknown as { clock: number };
  let clock = 0;
  while (!(
    color(clock) === 'red' &&
    color(clock + left - 0.5) === 'red' &&
    color(clock + left) !== 'red'
  ))
    clock += 0.5;
  clocks.clock = clock;
  const step = (dt: number, acts?: VisitorActs) =>
    world.step(
      dt,
      undefined,
      19,
      undefined,
      undefined,
      { rain: 0 },
      1,
      1.8,
      1,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      acts,
    );
  return {
    world,
    life,
    movers,
    light: { seed: SEED, midBlock: false },
    step,
    color: () => color(clocks.clock),
    /** From its nose to the stop line, m: below 0 once it is over it. */
    back: (m: Mover) =>
      (m.line === line(0) ? life.alongLine(m) / pm : -Infinity) -
      STOP_M -
      VEHICLES[m.vehicle!].length / 2,
    aside: (m: Mover) => life.offsetOf(m),
    speed: (m: Mover) => (m.v ?? m.speed) / pm,
    /** The first two that touch. */
    touching() {
      for (const [i, a] of movers.entries())
        for (const b of movers.slice(i + 1))
          if (bodiesOverlap(life.groundBodies(a)[0]!, life.groundBodies(b)[0]!, 0)) return [a, b];
      return undefined;
    },
  };
}
