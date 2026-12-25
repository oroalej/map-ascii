/** Where a crew at work in the street comes from, and goes home to (road-repair.ts, concrete-crew.ts). */
import type { Spot } from './crew-hands';
import { homely } from './errands';
import type { RepairSite } from './road-repair-sites';
import type { TileLife } from './simulate';

/** What of a site says where it lies, and how wide its street is, m. */
type Place = Pick<RepairSite, 'x' | 'y' | 'hx' | 'hy' | 'width'>;

/**
 * Where the nearest house on their side comes within `reach` of a spot at the curb; or if there is
 * none, or something else before it, `afar`. `behind` is how far across the next wall is `out` along
 * the street.
 */
export function doorNear(
  life: TileLife,
  site: Place,
  middle: Spot,
  { afar, reach, out = Infinity }: { afar: Spot; reach: number; out?: number },
): { door: Spot; behind: number } {
  const curb = site.width / 2;
  let behind = Infinity,
    door = afar,
    nearest = reach;
  for (const { kind, water, seating, rings } of life.geo.areas ?? []) {
    const [walls] = rings;
    if (kind !== 'blocked' || water || !walls) continue;
    const home = !seating && homely(walls, life.perMeter, Infinity);
    const ring = walls.map((p): Spot => {
      const [x, y] = [(p.x - site.x) / life.perMeter, (p.y - site.y) / life.perMeter];
      return [x * site.hx + y * site.hy, y * site.hx - x * site.hy];
    });
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]!;
      const wall = ay + ((out - ax) * (by - ay)) / (bx - ax);
      if (ax < out !== bx < out && wall > curb) behind = Math.min(behind, wall);
      const [x, y] = [bx - ax, by - ay];
      const along = ((middle[0] - ax) * x + (middle[1] - ay) * y) / (x * x + y * y || 1);
      const share = Math.min(1, Math.max(0, along));
      const at: Spot = [ax + x * share, ay + y * share];
      const far = Math.hypot(at[0] - middle[0], at[1] - middle[1]);
      // Some stand right at the curb.
      if (at[1] > curb - 0.5 && far < nearest) [nearest, door] = [far, home ? at : afar];
    });
  }
  return { door, behind };
}
