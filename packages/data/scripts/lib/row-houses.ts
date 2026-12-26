/**
 * Which buildings are rows of houses that the map has as one (`row_houses` in a city's pack), for the
 * tiles to part (@atlas/shared row-houses.ts) and for the colors of their roofs.
 */
import { packRing, rowHouses, type City, type LngLat } from '@atlas/shared';
import type { AtlasFeature } from '../03-normalize';
import { inBbox, localFrame } from './geo';
import { isFromPicture } from './seen-houses';

/** A row has as many houses as this, and in the pack's areas is as deep as one or two of them, m. */
const ROW = { houses: 3, deep: [5, 22] } as const;

export type Row = { id: string; ring: LngLat[]; long: number };

/** A building as a row, if it is one. */
export function rowOf(
  { geometry, properties }: AtlasFeature,
  config: City['row_houses'],
): Row | undefined {
  if (!config || geometry.type !== 'Polygon' || geometry.coordinates.length > 1) return undefined;
  const { id, class: cls, kind, height, name, landmark } = properties;
  if (cls !== 'building' || !height || landmark || isFromPicture(id)) return undefined;
  const ring = geometry.coordinates[0]!.slice(0, -1) as LngLat[];
  const [lng, lat] = ring[0]!;
  const terrace = kind === 'building=terrace';
  if (!terrace && (name || kind !== 'building=yes' || !config.areas?.some((area) => inBbox(lng, lat, area)))) return undefined; // prettier-ignore
  const { toMeters } = localFrame([lng, lat]);
  const points = ring.map(toMeters);
  let [long, twice] = [0, 0];
  points.forEach(([bx, by], i) => {
    const [ax, ay] = points[(i || points.length) - 1]!;
    long = Math.max(long, Math.hypot(bx - ax, by - ay));
    twice += ax * by - bx * ay;
  });
  const deep = Math.abs(twice) / 2 / long;
  if (long < ROW.houses * config.house_m) return undefined;
  if (!terrace && (deep < ROW.deep[0] || deep > ROW.deep[1] || long < 3 * deep)) return undefined;
  return { id, ring, long: config.house_m };
}

/** The outlines of a row's houses, closed. */
export function housesOf({ ring, long }: Row): LngLat[][] {
  const { toMeters, toLngLat } = localFrame(ring[0]!);
  const points = ring.map((at) => {
    const [x, y] = toMeters(at);
    // Down the map, as the tiles have it.
    return { x, y: -y };
  });
  return rowHouses(points, long, 1).map((house) => {
    const outline = house.map(({ x, y }) => toLngLat([x, -y]));
    return [...outline, outline[0]!];
  });
}

/** What the tiles learn of a row. */
export const rowProperties = ({ id, ring, long }: Row) =>
  ({ class: 'row', id, ring: packRing(ring), long }) as const;
