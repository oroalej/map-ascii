/**
 * Play meters: x east and y south of a fixed spot, on the Mercator plane the map is drawn on, so
 * that shapes, directions and right angles stay as drawn. It is scaled at the spot's latitude,
 * which is within a thousandth of true distance anywhere in a city.
 */
import type { Point } from '../life/occupancy';
import { EXTENT, lngLatToTile, MERCATOR_METERS, tileToLngLat } from '../raster/tile-space';

export type PlayFrame = {
  toMeters(lng: number, lat: number): Point;
  toLngLat(at: Point): [lng: number, lat: number];
};

/** The whole world as one tile: its units are the plane. */
const WORLD = { z: 0, x: 0, y: 0 } as const;

export function createPlayFrame(lng: number, lat: number): PlayFrame {
  const origin = lngLatToTile(WORLD, lng, lat);
  const scale = (MERCATOR_METERS / EXTENT) * Math.cos((lat * Math.PI) / 180);
  return {
    toMeters(lng, lat) {
      const p = lngLatToTile(WORLD, lng, lat);
      return { x: (p.x - origin.x) * scale, y: (p.y - origin.y) * scale };
    },
    toLngLat: (at) =>
      tileToLngLat(WORLD, { x: origin.x + at.x / scale, y: origin.y + at.y / scale }),
  };
}
