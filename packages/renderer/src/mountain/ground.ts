/** Places on the relief in meters from its north-west corner, as the clouds on it are laid out. */
import type { Relief } from '@atlas/shared';
import type { LngLatBounds } from '../life/procession';
import type { Meters } from '../life/sky';

type Lies = Pick<Relief, 'bounds'>;

const DEGREE = 111_320;
const across = ({ bounds }: Lies) =>
  DEGREE * Math.cos((((bounds[1] + bounds[3]) / 2) * Math.PI) / 180);

export const spanOf = (relief: Lies): Meters => {
  const [west, south, east, north] = relief.bounds;
  return [(east - west) * across(relief), (north - south) * DEGREE];
};
export const placeOf = (relief: Lies, lng: number, lat: number): Meters => [
  (lng - relief.bounds[0]) * across(relief),
  (relief.bounds[3] - lat) * DEGREE,
];

/** A picture of the ground in squares of `side` texels: 1 where any texel of one counts. */
export type Blocks = { side: number; has: Uint8Array };
const SIDE = 16;
const blocksIn = (texels: number) => Math.ceil(texels / SIDE);

export function blocksOf(cols: number, rows: number, counts: (texel: number) => boolean): Blocks {
  const across = blocksIn(cols),
    has = new Uint8Array(across * blocksIn(rows));
  for (let i = 0; i < cols * rows; i++) {
    const block = Math.floor(i / cols / SIDE) * across + Math.floor((i % cols) / SIDE);
    if (!has[block] && counts(i)) has[block] = 1;
  }
  return { side: SIDE, has };
}

/** Whether any of those are in a view: most of a city has none, and nothing is to be drawn there. */
export function anyIn(
  { bounds, cols, rows }: Pick<Relief, 'bounds' | 'cols' | 'rows'>,
  { side, has }: Blocks,
  [west, south, east, north]: LngLatBounds,
): boolean {
  const across = Math.ceil(cols / side);
  const block = (part: number, texels: number) => Math.floor((part * texels) / side);
  const lng = (at: number) => block((at - bounds[0]) / (bounds[2] - bounds[0]), cols),
    lat = (at: number) => block((bounds[3] - at) / (bounds[3] - bounds[1]), rows);
  const last = Math.min(across - 1, lng(east)),
    lowest = Math.min(Math.ceil(rows / side) - 1, lat(south));
  for (let row = Math.max(0, lat(north)); row <= lowest; row++)
    for (let col = Math.max(0, lng(west)); col <= last; col++)
      if (has[row * across + col]) return true;
  return false;
}
