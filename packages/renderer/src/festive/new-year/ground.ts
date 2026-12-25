/**
 * The ground in the pixels of one zoom (camera.ts `project`), which homes are told in too: what a
 * city lets off keeps its places there, whatever part of it one looks at.
 */
import { MERCATOR_METERS } from '@atlas/shared';
import { project, TILE_SIZE } from '../../camera';
import { FIREWORKS } from '../../fireworks-layout';
import type { Stage } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';

const { referenceZoom } = FIREWORKS;
export const placeOf = ([lng, lat]: LngLat) => project(lng, lat, referenceZoom);

export type Ground = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** How many m one of its pixels is. */
  meters: number;
};
export function groundOf({ bounds: [west, south, east, north] }: FestiveFrame): Ground {
  const [left, top] = placeOf([west, north]);
  const [right, bottom] = placeOf([east, south]);
  const meters =
    (MERCATOR_METERS * Math.cos((north * Math.PI) / 180)) / (TILE_SIZE * 2 ** referenceZoom);
  return { left, top, right, bottom, meters };
}

/** The other way round, for a place in or near the view. */
export function lngLatOf(
  { x, y }: { x: number; y: number },
  { bounds: [west, south, east, north] }: FestiveFrame,
  { left, top, right, bottom }: Ground,
): LngLat {
  return [
    west + ((x - left) / (right - left)) * (east - west),
    north - ((y - top) / (bottom - top)) * (north - south),
  ];
}

/** Where a place of it is on the stage, m. */
export type OnStage = (x: number, y: number) => readonly [number, number];
export function ontoStage(stage: Stage, frame: FestiveFrame, ground: Ground): OnStage {
  const [west, south, east, north] = frame.bounds;
  const [x0, y0] = stage.spot([west, north]);
  const [x1, y1] = stage.spot([east, south]);
  const { left, top, right, bottom } = ground;
  const [across, down] = [(x1 - x0) / (right - left), (y1 - y0) / (bottom - top)];
  return (x, y) => [x0 + (x - left) * across, y0 + (y - top) * down];
}
