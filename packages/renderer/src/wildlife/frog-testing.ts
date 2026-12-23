/** Made-up ground for the tests of the frogs, and a view of it as they are given one. */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { classId, type RenderClass } from '../classes';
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
    past: false,
    crowd: 1,
    ...more,
  };
}
