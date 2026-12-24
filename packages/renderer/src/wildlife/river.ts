/**
 * Which way the rivers flow (wildlife/): along the middle line that each is mapped by, whose points
 * run downstream, as OpenStreetMap has them. Canals and ponds stand still.
 */
import { localMetricProjection } from '@atlas/shared';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { tileToLngLat } from '../raster/tile-space';
import type { LngLat } from './scene';

/**
 * The flow somewhere: which way it goes, as a step of one meter east and south, and how far from the
 * river's middle line that is, m: more than 0 on the right as one goes with it, less on the left.
 */
export type Flow = { east: number; south: number; aside: number };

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
  flowAt(at: LngLat, far: number): Flow | undefined {
    const { to } = localMetricProjection([...at]);
    let flow: Flow | undefined;
    let nearest = far;
    // A degree of longitude is no longer than one of latitude, so nothing nearer is passed over.
    const [across, down] = [to([at[0] + 1, at[1]])[0], to([at[0], at[1] + 1])[1]];
    const [east, north] = [far / across, far / down];
    for (const [from, end] of this.reaches) {
      if (Math.min(from[0], end[0]) > at[0] + east || Math.max(from[0], end[0]) < at[0] - east)
        continue;
      if (Math.min(from[1], end[1]) > at[1] + north || Math.max(from[1], end[1]) < at[1] - north)
        continue;
      const [ax, ay] = to([...from]),
        [bx, by] = to([...end]);
      const [dx, dy] = [bx - ax, by - ay];
      const long = Math.hypot(dx, dy);
      if (!long) continue;
      const along = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (long * long)));
      const [x, y] = [ax + dx * along, ay + dy * along];
      const away = Math.hypot(x, y);
      if (away > nearest) continue;
      nearest = away;
      flow = { east: dx / long, south: -dy / long, aside: dx * y - dy * x < 0 ? -away : away };
    }
    return flow;
  }
}
