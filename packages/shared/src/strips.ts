/** Where an area of long strips lies (`climate.crops.strips`), for the pipeline and the map alike. */
import type { StripsConfig } from './climate';

/** Two farms of long strips side by side, along them and across, m: an area is whole ones of these. */
export const LONG_BLOCK = { long: 204.8, wide: 102.4 } as const;

/** Its first corner, m east and south, which way `u` runs, and how far it reaches along that and across. */
export type StripsArea = {
  x: number;
  y: number;
  heading: number;
  cos: number;
  sin: number;
  long: number;
  wide: number;
};

/** `middle` is where the area's own is, m east and south of anything. */
export function stripsArea(
  { bearing, size }: Pick<StripsConfig['areas'][number], 'bearing' | 'size'>,
  [x, y]: readonly [number, number],
): StripsArea {
  // Bearings count from north, and `y` grows to the south.
  const heading = ((bearing - 90) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  const [long, wide] = [LONG_BLOCK.long, LONG_BLOCK.wide].map(
    (block, axis) => Math.max(1, Math.round(size[axis]! / block)) * block,
  ) as [number, number];
  return {
    x: x - (long * cos - wide * sin) / 2,
    y: y - (long * sin + wide * cos) / 2,
    ...{ heading, cos, sin, long, wide },
  };
}
/** Where a place is along an area's strips and across them, m. */
export const alongStrips = ({ x, y, cos, sin }: StripsArea, px: number, py: number) =>
  [(px - x) * cos + (py - y) * sin, (py - y) * cos - (px - x) * sin] as const;
export function inStrips(area: StripsArea, x: number, y: number): boolean {
  const [u, v] = alongStrips(area, x, y);
  return u >= 0 && v >= 0 && u < area.long && v < area.wide;
}
