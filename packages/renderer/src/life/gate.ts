/** Where a yard off the streets opens onto one: how its trucks leave the traffic there and get back into it (depot/, docks/). */
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LifeViewContext } from './births';
import type { CrashWorld } from './crash';
import { LifeLine } from './geometry';
import type { LngLatBounds } from './procession';
import { hashString } from './random';
import type { ServiceStop } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import type { CraftType } from './vehicles';

type LngLat = readonly [number, number];
type Streets = Pick<CrashWorld, 'tiles' | 'owns'>;
/** A place on a street, `on` its middle, going one way: so many m along it. */
export type Lane = { life: TileLife; line: number; dir: 1 | -1; at: number; on: LngLat };
export const METERS_PER_DEGREE = 111_320;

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
