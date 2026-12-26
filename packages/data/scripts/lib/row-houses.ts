/**
 * Which buildings are rows of houses that the map has as one (`row_houses` in a city's pack), for the
 * tiles to part (@atlas/shared row-houses.ts) and for the colors of their roofs.
 */
import {
  packRing,
  ROOF_COLORS,
  rowHouses,
  unpackRing,
  type City,
  type LngLat,
  type RoofColor,
} from '@atlas/shared';
import type { AtlasFeature } from '../03-normalize';
import { inBbox, localFrame } from './geo';
import { roofColorOf, type SeenRoof } from './roof-colors';
import { isFromPicture } from './seen-houses';

/** A row has as many houses as this, and in the pack's areas is as deep as one or two of them, m. */
const ROW = { houses: 3, deep: [5, 22] } as const;

/** How light a cream roof is that passes for white, in ten-thousandths of the light that falls on it. */
const CREAM = 1800;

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
  const terrace = kind === 'building=terrace' || !!config.ways?.includes(id);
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

/** The outlines of a row's houses, closed, exactly as the tiles part it: in their order. */
export const housesOf = ({ ring, long }: Row): LngLat[][] =>
  rowHouses(unpackRing(packRing(ring)), long);

/** The id of a row's house. */
export const houseId = (row: string, nth: number): string => `${row}/${nth}`;

/**
 * What color a row's house shows, or nothing where leaves hide it. Its neighbors' colors are in it
 * too, as a pixel is wider than a house, and so half of what they take away is given back. A pale
 * roof with a warm tint is cream: the nearest of the map's colors are white, and tan for a dull one.
 */
export function houseColor({ color, around, sure }: SeenRoof): RoofColor | undefined {
  const own = color.map((v, band) => around[band]! + (v - around[band]!) / Math.sqrt(sure));
  const name = roofColorOf(own);
  if (name !== 'pale') return name;
  const [red, green, blue] = own as [number, number, number];
  if (red < 1.05 * green) return name;
  return 0.3 * red + 0.59 * green + 0.11 * blue > CREAM ? 'white' : 'tan';
}

/** The colors of a row's houses, a letter for each; a dot is one that isn't known. */
export const packColors = (colors: readonly (RoofColor | undefined)[]): string =>
  colors.map((color) => (color ? String(ROOF_COLORS.indexOf(color)) : '.')).join('');

/** What the tiles learn of a row. */
export const rowProperties = ({ id, ring, long }: Row, roofs?: string) =>
  ({ class: 'row', id, ring: packRing(ring), long, ...(roofs && { roofs }) }) as const;
