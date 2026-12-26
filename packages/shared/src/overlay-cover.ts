/**
 * Where an archive that adds to a city's own (`<city>.beyond.pmtiles`, DATA.md) has anything, so that the
 * map asks for it only there.
 */
import type { TileAddress } from './tile-space';

/** The tiles of one zoom that have something: a row of them a string, `#` for one that has, `.` for one that hasn't. */
export type OverlayCover = {
  z: number;
  /** The tile that the first row starts with. */
  x: number;
  y: number;
  rows: string[];
  /** The zoom that it begins at. */
  from: number;
};

export function coverOf(
  z: number,
  tiles: readonly { x: number; y: number }[],
  from: number,
): OverlayCover {
  const x = Math.min(...tiles.map((tile) => tile.x)),
    y = Math.min(...tiles.map((tile) => tile.y));
  const width = Math.max(...tiles.map((tile) => tile.x)) - x + 1,
    height = Math.max(...tiles.map((tile) => tile.y)) - y + 1;
  const has = new Set(tiles.map((tile) => `${tile.x}/${tile.y}`));
  const row = (j: number) =>
    Array.from({ length: width }, (_, i) => (has.has(`${x + i}/${y + j}`) ? '#' : '.')).join('');
  return { z, x, y, rows: Array.from({ length: height }, (_, j) => row(j)), from };
}

/** Whether a map tile of any zoom has something of it. */
export function isCovered(cover: OverlayCover, tile: Pick<TileAddress, 'z' | 'x' | 'y'>): boolean {
  if (tile.z < cover.from) return false;
  const by = 2 ** (cover.z - tile.z);
  const x0 = Math.floor(tile.x * by) - cover.x,
    y0 = Math.floor(tile.y * by) - cover.y;
  const across = Math.max(1, by);
  return cover.rows
    .slice(Math.max(0, y0), Math.max(0, y0 + across))
    .some((row) => row.slice(Math.max(0, x0), Math.max(0, x0 + across)).includes('#'));
}
