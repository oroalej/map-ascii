/**
 * Which way the rivers flow (wildlife/): along the middle line that each is mapped by, whose points
 * run downstream, as OpenStreetMap has them. Canals and ponds stand still.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { tileToLngLat } from '../raster/tile-space';
import type { LngLat, WildScene } from './scene';

/**
 * The flow somewhere: which way it goes, as a step of one meter east and south, and how far from the
 * river's middle line that is, m: more than 0 on the right as one goes with it, less on the left.
 */
type Flow = { east: number; south: number; aside: number };

/**
 * How fast a river runs by itself in its middle, m/s, and how many times as fast more while rain from the
 * mountain comes down, and when the streets and the creeks of a drenched city run into it.
 */
export const RUNS = { river: 0.45, rush: 3, swell: 2.6 } as const;
/**
 * How fast the river runs in its middle there, m/s; less than 0 while the tide takes it back up. For
 * whatever the water carries, turns or bends: it needs to know nothing else of the tide or the rain.
 */
export const currentAt = (
  { current, rush = 0 }: Pick<WildScene, 'current' | 'rush'>,
  at: LngLat,
): number => current?.(at) ?? RUNS.river * (1 + RUNS.rush * rush);

/** Each piece of a line as where it starts and ends. */
type Reach = readonly [from: LngLat, to: LngLat];
const known = new WeakMap<LifeGeometry, readonly Reach[]>();
function reachesOf({ tile, life }: LifeTile): readonly Reach[] {
  let reaches = known.get(life);
  if (reaches) return reaches;
  const all: Reach[] = [];
  const { coords, starts, kinds } = life;
  const at = (i: number): LngLat =>
    tileToLngLat(tile, { x: coords[i * 2]!, y: coords[i * 2 + 1]! });
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line] !== LifeLine.river) continue;
    for (let i = starts[line]!; i + 1 < starts[line + 1]!; i++) all.push([at(i), at(i + 1)]);
  }
  known.set(life, (reaches = all));
  return reaches;
}

/** The rivers of the tiles on screen. */
export class Rivers {
  private tiles: readonly LifeTile[] | undefined;
  private reaches: readonly Reach[] = [];

  update(tiles: readonly LifeTile[]) {
    if (tiles === this.tiles) return;
    this.tiles = tiles;
    this.reaches = tiles.flatMap(reachesOf);
  }
  /** How the nearest river within `far` m flows, if there is one. */
  flowAt([lng, lat]: LngLat, far: number): Flow | undefined {
    // Asked for hundreds of times as the map moves, so it makes nothing on its way.
    const ky = METERS_PER_DEGREE,
      kx = ky * Math.cos((lat * Math.PI) / 180);
    const [east, north] = [far / kx, far / ky];
    let flow: Flow | undefined;
    let nearest = far;
    for (const [from, end] of this.reaches) {
      if (Math.min(from[0], end[0]) > lng + east || Math.max(from[0], end[0]) < lng - east)
        continue;
      if (Math.min(from[1], end[1]) > lat + north || Math.max(from[1], end[1]) < lat - north)
        continue;
      const ax = (from[0] - lng) * kx,
        ay = (from[1] - lat) * ky;
      const dx = (end[0] - from[0]) * kx,
        dy = (end[1] - from[1]) * ky;
      const long = Math.hypot(dx, dy);
      if (!long) continue;
      const along = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (long * long)));
      const x = ax + dx * along,
        y = ay + dy * along;
      const away = Math.hypot(x, y);
      if (away > nearest) continue;
      nearest = away;
      flow = { east: dx / long, south: -dy / long, aside: dx * y - dy * x < 0 ? -away : away };
    }
    return flow;
  }
}
