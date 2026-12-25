/** Which of the map's houses could burn (fire/fires.ts): small ones that nobody knows by name. */
import { localMetricProjection } from '@atlas/shared';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import type { FeatureInfo } from '../raster/geometry';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import type { House } from './blaze';

export const HOMES = {
  /** How much ground it covers, m², and how high it is, m. */
  area: [28, 260],
  high: [2, 8],
  /** How long it may be for its width: a row of stalls or a warehouse is no home. */
  slim: 3.2,
  /** What the map may say it is (`FeatureInfo.kind`): no clinic, no school and no fire station, named or not. */
  kinds: /^building=(yes|house|residential|detached|semidetached_house|bungalow|hut|farm)$/,
} as const;

/** The houses whose middle is within `bounds`, each once. */
export function housesIn(
  tiles: readonly { tile: LifeTile['tile']; life: Pick<LifeTile['life'], 'roofs'> }[],
  [west, south, east, north]: LngLatBounds,
  featureById: (id: string) => FeatureInfo | null | undefined,
): House[] {
  const houses = new Map<string, House>();
  for (const { tile, life } of tiles) {
    const { roofs } = life;
    roofs?.items.forEach(({ id, anchor }, i) => {
      const [lng, lat] = tileToLngLat(tile, anchor);
      if (lng < west || lng > east || lat < south || lat > north || houses.has(id)) return;
      const [first, last] = [roofs.polygonStarts[i]!, roofs.polygonStarts[i + 1]!];
      // A house round a yard is somebody's palace.
      if (last - first > 1) return;
      const [from, to] = [roofs.ringStarts[first]!, roofs.ringStarts[first + 1]!];
      const points = Array.from({ length: to - from }, (_, p) => ({
        x: roofs.coords[2 * (from + p)]!,
        y: roofs.coords[2 * (from + p) + 1]!,
      }));
      // Of one on the edge of the tile there may be only a part.
      if (points.some(({ x, y }) => x <= 0 || y <= 0 || x >= EXTENT || y >= EXTENT)) return;
      const house = homeOf(
        id,
        points.map((point) => tileToLngLat(tile, point)),
      );
      const known = house && featureById(id);
      if (!known || known.class !== 'building' || known.parentId) return;
      if (known.name || known.landmarkId || known.notable) return;
      const { height = 0, kind = 'building=yes' } = known;
      if (!HOMES.kinds.test(kind)) return;
      if (height < HOMES.high[0] || height > HOMES.high[1]) return;
      houses.set(id, { ...house, high: height });
    });
  }
  return [...houses.values()];
}

/** It as a house, if it is of the size and shape of one. */
function homeOf(
  id: string,
  outline: (readonly [number, number])[],
): Omit<House, 'high'> | undefined {
  const { to, from } = localMetricProjection(outline[0]!);
  const ring = outline.map((place) => {
    const [x, y] = to(place);
    return [x, -y] as const;
  });
  const [ex, ey] = ring.at(-1)!;
  if (Math.hypot(ex, ey) < 0.01) ring.pop();
  if (ring.length < 3) return undefined;
  let [area, mx, my, round] = [0, 0, 0, 0];
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    const twice = ax * by - bx * ay;
    area += twice / 2;
    mx += ((ax + bx) * twice) / 6;
    my += ((ay + by) * twice) / 6;
    round += Math.hypot(bx - ax, by - ay);
  });
  const size = Math.abs(area);
  if (size < HOMES.area[0] || size > HOMES.area[1]) return undefined;
  // How long a rectangle as big, and as far round, is for its width.
  const half = round / 4;
  const uneven = Math.sqrt(Math.max(0, half ** 2 - size));
  if ((half + uneven) / Math.max(0.1, half - uneven) > HOMES.slim) return undefined;
  const middle = [mx / area, my / area] as const;
  return {
    id,
    at: from([middle[0], -middle[1]]),
    ring: ring.map(([x, y]) => [x - middle[0], y - middle[1]]),
    area: size,
  };
}
