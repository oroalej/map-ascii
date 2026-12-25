import { EXTENT, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import type { StreetTile } from '../block';

const tile = { z: 15, x: 27594, y: 15132 };
/** Places are in meters from the middle of a tile, to the east and to the south. */
export type Meters = readonly [number, number];
const units = ([x, y]: Meters) =>
  [EXTENT / 2 + x / metersPerUnit(tile), EXTENT / 2 + y / metersPerUnit(tile)] as const;
export const place = (at: Meters) => {
  const [x, y] = units(at);
  return tileToLngLat(tile, { x, y });
};
/** A tile with nothing but these lines in it, each of a kind of `LifeLine`. */
export const streets = (...lines: [kind: number, ...points: Meters[]][]): StreetTile => {
  const points = lines.map(([, ...line]) => line);
  return {
    tile,
    life: {
      coords: Float32Array.from(points.flat().flatMap(units)),
      starts: Uint32Array.from([0, ...points.map((_, i) => points.slice(0, i + 1).flat().length)]),
      kinds: Uint8Array.from(lines.map(([kind]) => kind)),
    },
  };
};
/** Streets that cross, `wide` m apart to the east and `deep` m to the south, one of them 4 m south of the middle. */
export const gridOf = (kind: number, wide: number, deep: number, turn = 0): StreetTile => {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const turned = ([x, y]: Meters): Meters => [x * cos - y * sin, x * sin + y * cos];
  const lines: [number, ...Meters[]][] = [];
  for (let x = wide / 2 - 5 * wide; x < 500; x += wide)
    lines.push([kind, turned([x, -500]), turned([x, 500])]);
  for (let y = 4 - 6 * deep; y < 500; y += deep)
    lines.push([kind, turned([-500, y]), turned([500, y])]);
  return streets(...lines);
};
