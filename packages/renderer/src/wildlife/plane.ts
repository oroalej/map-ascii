/**
 * The ground as whoever moves over it here goes by it: meters east and north of some place, and ways
 * in radians from the east to the north; and whether the visitor sees a place.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import type { LngLatBounds } from '../life/procession';
import type { LngLat } from './scene';

export type Spot = { x: number; y: number };
export type Range = readonly [number, number];

/** How far it is; `Math.hypot` takes several times as long, and every bird looks at every other. */
export const apart = (a: Spot, b: Spot) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
export const bearing = (from: Spot, to: Spot) => Math.atan2(to.y - from.y, to.x - from.x);
/** So far from a place, `way` from it. */
export const off = ({ x, y }: Spot, way: number, far: number): Spot => ({
  x: x + Math.cos(way) * far,
  y: y + Math.sin(way) * far,
});
/** How far it is to turn from one way to another, -π to π. */
export const turnTo = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const clamp = (by: number, most: number) => Math.max(-most, Math.min(most, by));

/** Whether a place is in the view, or no more than so many m outside it. */
export function inside(
  [west, south, east, north]: LngLatBounds,
  [lng, lat]: LngLat,
  meters = 0,
): boolean {
  const up = meters / METERS_PER_DEGREE;
  const across = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - across && lng < east + across && lat > south - up && lat < north + up;
}
/** A place so many m east and south of another. */
export function placed([lng, lat]: LngLat, [east, south]: readonly [number, number]): LngLat {
  const across = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  return [lng + east / across, lat - south / METERS_PER_DEGREE];
}
