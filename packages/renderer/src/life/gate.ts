/** Where a yard off the streets opens onto one: how its trucks leave the traffic there and get back into it (depot/, docks/). */
import type { Spot } from '../fields/land';
import { plus, type Pose } from '../fields/way';
import { apart } from '../math';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LifeViewContext } from './births';
import type { CrashWorld } from './crash';
import { LifeLine } from './geometry';
import type { LngLatBounds } from './procession';
import { hashString } from './random';
import type { Row } from './row';
import type { DrivingRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import type { CraftType } from './vehicles';

type LngLat = readonly [number, number];
type Streets = Pick<CrashWorld, 'tiles' | 'owns'>;
/** A place on a street, `on` its middle, going one way: so many m along it. */
export type Lane = { life: TileLife; line: number; dir: 1 | -1; at: number; on: LngLat };
export const METERS_PER_DEGREE = 111_320;
/** What a yard needs of the world (life/world/works.ts). */
export type YardWorld = Pick<
  CrashWorld,
  'tiles' | 'takeOver' | 'handBack' | 'forget' | 'view' | 'owns'
> & {
  readonly service: Pick<
    ServiceVehicles,
    'send' | 'cancel' | 'remove' | 'release' | 'thinkAgain' | 'wayLeft' | 'bodyOf'
  >;
};
export const GATE = {
  /** How fast they drive, and slowly, and while one has to wait before the yard, m/s. */
  pace: 4.2,
  slows: 2,
  creeps: 0.05,
  /** It leaves the street within so many m of where it turns off, waits so far before that, and turns only while nobody else drives nearer than this. */
  within: 3,
  waits: 24,
  clears: 13,
  joins: 20,
  /** None sets off while one that comes is nearer than this. */
  yields: 70,
  /** How often one tries to get back among the traffic, s, and after how many times it is given up. */
  retry: 0.5,
  stuck: 120,
} as const;

export function boxOf(ring: readonly LngLat[]): LngLatBounds {
  const [lngs, lats] = [0, 1].map((axis) => ring.map((at) => at[axis]!)) as [number[], number[]];
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}
/** Whether a yard is in view, or so many m from it. */
export function inReach(view: LifeViewContext | undefined, box: LngLatBounds, metres: number) {
  if (!view) return false;
  const [west, south, east, north] = view.bounds,
    off = metres / METERS_PER_DEGREE;
  return box[0] < east + off && box[2] > west - off && box[1] < north + off && box[3] > south - off;
}

/** The lane on which one comes to a place, going its way. */
export function laneAt(
  { tiles, owns }: Streets,
  [lng, lat]: LngLat,
  way: LngLat,
): Lane | undefined {
  for (const life of tiles.values()) {
    const { geo, perMeter: pm } = life,
      { x, y } = lngLatToTile(life.tile, lng, lat);
    if (!owns(life, { x: x / pm, y: y / pm })) continue;
    let best: (Lane & { off: number }) | undefined;
    for (let line = 0; line < geo.kinds.length; line++) {
      let along = 0;
      for (let i = geo.starts[line]!; i < geo.starts[line + 1]! - 1; i++) {
        const [ax, ay, bx, by] = [0, 1, 2, 3].map((k) => geo.coords[2 * i + k]!) as [number, number, number, number]; // prettier-ignore
        const [dx, dy] = [bx - ax, by - ay],
          long = Math.hypot(dx, dy) || 1;
        const on = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long ** 2)),
          off = Math.hypot(ax + dx * on - x, ay + dy * on - y) / pm,
          straight = (dx * way[0] + dy * way[1]) / long;
        if (
          off < Math.min(4, best?.off ?? Infinity) &&
          Math.abs(straight) > 0.8 &&
          geo.kinds[line]! <= LifeLine.roadMinor
        ) {
          const from = (along + long * on) / pm;
          const dir = straight > 0 ? 1 : -1;
          best = {
            ...{ life, line, dir, off, at: dir === 1 ? from : life.lineLength(line) / pm - from },
            on: tileToLngLat(life.tile, { x: ax + dx * on, y: ay + dy * on }),
          };
        }
        along += long;
      }
    }
    if (best) return best;
  }
  return undefined;
}
/** By a place on a street, that way: such a stop is on the middle of it. */
export const passing = (world: Streets, at: LngLat, way: LngLat): ServiceStop => ({
  at: laneAt(world, at, way)?.on ?? at,
  heading: way,
  through: true,
  seconds: 0,
});
/** Whether nobody but `but` drives on the streets nearer than so many m to a place. */
export function roomAt({ tiles }: Streets, [lng, lat]: LngLat, metres: number, but?: Mover) {
  for (const { movers, tile, perMeter } of tiles.values()) {
    const { x, y } = lngLatToTile(tile, lng, lat);
    for (const m of movers)
      if (m !== but && m.kind === 'vehicle' && Math.hypot(m.x - x, m.y - y) < metres * perMeter)
        return false;
  }
  return true;
}
/** One on its lane on the way out, before it is among the traffic. */
export function leaving(
  { life, line, dir, at }: Lane,
  { id, craft, paint, pace }: { id: string; craft: CraftType; paint: number; pace: number },
): Mover | undefined {
  const { perMeter: pm } = life;
  return life.placeSeed(
    {
      ...{ kind: 'vehicle', vehicle: craft, line, dir, from: 0, d: 0, extra: true },
      ...{ speed: pace * pm, v: 0, paint, lane: 0, pause: 0, rank: 0 },
      ...{ x: 0, y: 0, hx: 1, hy: 0, routing: { seed: hashString(id) >>> 0, turns: 0 } },
    },
    (dir === 1 ? at : life.lineLength(line) / pm - at) * pm,
  );
}

/** Has the traffic on the streets stop before a truck that turns there, or no longer: it isn't among them itself. */
export function blocks(
  { tiles }: Streets,
  owner: object,
  row: Row,
  trucks: readonly { pose: Pose; long: number; wide: number }[],
) {
  for (const life of tiles.values()) {
    if (!trucks.length) {
      life.blocks.delete(owner);
      continue;
    }
    const { tile, perMeter: pm } = life;
    life.blocks.set(
      owner,
      trucks.flatMap(({ pose: { at, way }, long, wide }) =>
        // Three circles are as good as its outline.
        [-1, 0, 1].map((by) => {
          const [lng, lat] = row.lngLat(plus(at, way, (by * (long - wide)) / 2));
          return { ...lngLatToTile(tile, lng, lat), reach: (wide / 2) * pm };
        }),
      ),
    );
  }
}

/** How far from where they turn off the street somebody on it is. */
export const farFrom = (row: Row, { life, mover }: DrivingRun) =>
  apart(row.meters(tileToLngLat(life.tile, mover)), row.in.at);

/** Where one that is to turn off the street here is, and how far before that; none if it is past it, or on another street. */
export function approach({ service }: YardWorld, row: Row, run: DrivingRun) {
  const body = service.bodyOf(run),
    { perMeter: pm, tile } = run.life;
  if (!body) return undefined;
  const pose: Pose = {
    at: row.meters(tileToLngLat(tile, { x: body.x * pm, y: body.y * pm })),
    way: [body.hx, body.hy],
  };
  const { at, way } = row.in;
  const before = (at[0] - pose.at[0]) * way[0] + (at[1] - pose.at[1]) * way[1];
  if (pose.way[0] * way[0] + pose.way[1] * way[1] < 0.9 || before < -GATE.within) return undefined;
  return { pose, far: apart(pose.at, at) };
}
/** Has it wait on the street until the yard is `free` and nobody is in its way, and then takes it off that. */
export function turnsOff(
  world: YardWorld,
  row: Row,
  run: DrivingRun,
  { pose, far }: { pose: Pose; far: number },
  free: boolean,
): { pose: Pose; v: number } | undefined {
  const { life, mover } = run,
    { at, way } = row.in;
  const across: Spot = [at[0] + way[0] * 6, at[1] + way[1] * 6],
    ready = free && roomAt(world, row.lngLat(across), GATE.clears, mover);
  if (far < GATE.waits && !ready) run.pace = far < GATE.within + 3 ? GATE.creeps : GATE.slows;
  if (far > GATE.within || !ready) return undefined;
  const v = (mover.v ?? 0) / life.perMeter;
  // Its run is over by itself once it is off the street, and whoever follows it with the camera stays with it.
  world.takeOver(life, mover);
  mover.service = undefined;
  Object.assign(mover, { extra: true, speed: GATE.pace * life.perMeter });
  return { pose, v };
}
/** Puts one that is at the street among the traffic: where it is now, `false` while there is no room, and nothing without a street. */
export function rejoins(world: YardWorld, row: Row, id: string, mover: Mover, v: number) {
  const { at, way } = row.out,
    lane = laneAt(world, row.lngLat(at), way);
  // One of the city's own may go where others would be stuck.
  mover.service = { id };
  if (!lane) return undefined;
  const { life } = lane;
  return world.handBack(life, mover, lane.line, lane.dir, lane.at, v) && { life, mover };
}
