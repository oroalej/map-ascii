/** Made-up ground for the tests of the wild ones, and a view of it as they are given one. */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { classId, type RenderClass } from '../classes';
import { PLACE_CODES, PLACE_STRIDE, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { lngLatToTile } from '../raster/tile-space';
import type { WildScene } from './scene';

/** What lies so many meters east and south of `HERE`. */
export type Land = (east: number, south: number) => RenderClass;
export const HERE = [123.2, 13.62] as const;
const metric = localMetricProjection([...HERE]);
/** Where that is on the map. */
export const placeAt = (east: number, south: number) => metric.from([east, -south]);
/** Meters east and south of `HERE`. */
export const metersTo = (at: readonly [number, number]) => {
  const [east, north] = metric.to(at);
  return [east, -north] as const;
};

type Spot = readonly [east: number, south: number];
/** The tile round `HERE`, with lines on it such as rivers, by `LifeLine`, and places of some kind. */
export function tileOn({
  lines = [],
  places = [],
}: {
  lines?: readonly { kind: number; points: readonly Spot[] }[];
  places?: readonly { kind: (typeof PLACE_CODES)[number]; at: Spot }[];
}): LifeTile {
  const zoom = 16,
    n = 2 ** zoom;
  const { x, y } = lngLatToTile({ z: 0, x: 0, y: 0 }, ...HERE);
  const world = lngLatToTile({ z: 0, x: 0, y: 0 }, 180, 0).x;
  const tile = { z: zoom, x: Math.floor((x / world) * n), y: Math.floor((y / world) * n) };
  const unitsAt = (spot: Spot) => {
    const at = lngLatToTile(tile, ...placeAt(...spot));
    return [at.x, at.y];
  };
  const life: Partial<LifeGeometry> = {
    coords: Float32Array.from(lines.flatMap(({ points }) => points.flatMap(unitsAt))),
    starts: Uint32Array.from(
      [0, ...lines].map((_, i) =>
        lines.slice(0, i).reduce((n, { points }) => n + points.length, 0),
      ),
    ),
    kinds: Uint8Array.from(lines.map(({ kind }) => kind)),
    places: Float32Array.from(
      places.flatMap(({ kind, at }) => {
        const place = Array<number>(PLACE_STRIDE).fill(0);
        [place[0], place[1]] = unitsAt(at) as [number, number];
        place[2] = PLACE_CODES.indexOf(kind);
        return place;
      }),
    ),
  };
  return { key: 'here', tile, life: life as LifeGeometry };
}

/** A view so many meters large round a place, where a character covers `wide` meters. */
export function sceneOn(
  land: Land,
  {
    size: [width, height] = [120, 80],
    middle: [x, y] = [0, 0],
    wide = 0.7,
    ...more
  }: { size?: [number, number]; middle?: [number, number] } & Partial<WildScene> = {},
): WildScene {
  // Two cells of the class buffer to a meter.
  const [cols, rows] = [width * 2, height * 2];
  const [left, top] = [x - width / 2, y - height / 2];
  const texels = new Uint8Array(cols * rows * 4);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++)
      texels[4 * (row * cols + col)] = classId(land(left + (col + 0.5) / 2, top + (row + 0.5) / 2));
  const [west, north] = placeAt(left, top),
    [east, south] = placeAt(left + width, top + height);
  return {
    clock: 0,
    time: 0,
    zoom: 19.5,
    bounds: [west, south, east, north],
    wide,
    tall: wide * 1.65,
    agents: [],
    tiles: [],
    read: {
      texels,
      left: 0,
      top: 0,
      width: cols,
      height: rows,
      toCell: (lng, lat) => [
        (lng - west) * METERS_PER_DEGREE * Math.cos((HERE[1] * Math.PI) / 180) * 2,
        (north - lat) * METERS_PER_DEGREE * 2,
      ],
      ground: { meterOrigin: [1000 + left, 1000 + top], meterStep: [0.5, 0.5] },
    },
    fixtures: [],
    lit: false,
    sunAltitude: 40,
    minutes: 12 * 60,
    rain: 0,
    wet: 0,
    crowd: 1,
    ...more,
  };
}
