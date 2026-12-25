/**
 * The trees that stand by a street, which a storm can break a branch off (life/branches.ts). The
 * simulation itself knows no trees. The layout the tile worker writes and that reads, a record each,
 * for the trees of the tile itself: the tree's x and y (tile units), the radius of its crown (m) and
 * its seed; and then the street beside it, by its place and not by its line, which may still be split:
 * the nearest place on its center line (tile units), which way it runs there, with the tree on its
 * right (a unit vector), and half its width (m).
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { TREE_KINDS } from '../classes';
import type { DryingLines } from '../life/palay';
import { LifeLine } from '../life/geometry';
import type { TreeRecord } from './tree-records';

export const ROAD_TREE_STRIDE = 9;
export const ROAD_TREE = {
  /** So far from its rim to the curb a crown still is by the street, m. */
  reach: 12,
  /** A smaller crown has no branch that would be in anyone's way, m. */
  radius: 1.8,
} as const;

const PALM = TREE_KINDS.indexOf('palm') + 1;

/** `extent`: a tile has the trees within it, and its neighbors have the others. */
export function roadTrees(
  trees: readonly TreeRecord[],
  { coords, starts, kinds, widths }: Omit<DryingLines, 'lineIds'>,
  unitMeters: number,
  extent: number,
): Float32Array | undefined {
  const out: number[] = [];
  for (const [x, y, crown, , seed, kind] of trees) {
    const radius = crown * unitMeters;
    if (kind === PALM || radius < ROAD_TREE.radius) continue;
    if (x < 0 || y < 0 || x >= extent || y >= extent) continue;
    // How far from its trunk to the nearest curb, m.
    let far = radius + ROAD_TREE.reach;
    let street: number[] | undefined;
    for (let line = 0; line < kinds.length; line++) {
      if (kinds[line]! > LifeLine.roadMinor) continue;
      const half = (widths[line] || DEFAULT_ROAD_WIDTH_M) / 2;
      const most = (far + half) / unitMeters;
      for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
        const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!];
        const [bx, by] = [coords[v * 2 + 2]!, coords[v * 2 + 3]!];
        if (Math.min(ax, bx) > x + most || Math.max(ax, bx) < x - most) continue;
        if (Math.min(ay, by) > y + most || Math.max(ay, by) < y - most) continue;
        const [dx, dy] = [bx - ax, by - ay];
        const long = Math.hypot(dx, dy);
        if (!long) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long ** 2));
        const [px, py] = [ax + dx * t, ay + dy * t];
        const away = Math.hypot(x - px, y - py) * unitMeters - half;
        if (away >= far) continue;
        far = away;
        const way = (y - py) * dx - (x - px) * dy < 0 ? -1 : 1;
        street = [px, py, (way * dx) / long, (way * dy) / long, half];
      }
    }
    if (street) out.push(x, y, radius, seed, ...street);
  }
  return out.length ? Float32Array.from(out) : undefined;
}
