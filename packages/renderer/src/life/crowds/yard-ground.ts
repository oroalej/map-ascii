/** The ground that the terminals of the pack have for themselves (yards.ts): nobody else parks there. */
import type { RuntimeTerminal } from '@atlas/shared';
import { clamp, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { pointInside } from '../occupancy';
import type { TileLife } from '../tile/tile-life';

/** So far from the middle of a row other cars stay away, m. */
const CLEARS = 9;

/**
 * Whether a place on a tile, in its units, is on one of the yards: near one of the rows, or on the
 * lot that they stand on. Nothing where the tile has none.
 */
export function onYards(
  terminals: readonly RuntimeTerminal[],
  { tile, perMeter, geo }: Pick<TileLife, 'tile' | 'perMeter' | 'geo'>,
): ((at: Point) => boolean) | undefined {
  if (!terminals.length) return;
  const reach = CLEARS * perMeter;
  const rows = terminals.flatMap(({ rows }) =>
    rows.map(({ from, to }) => [lngLatToTile(tile, ...from), lngLatToTile(tile, ...to)] as const),
  );
  const lots = (geo.areas ?? []).filter(
    ({ kind, rings }) =>
      kind === 'parking' && rows.some((ends) => ends.some((end) => pointInside(end, rings))),
  );
  return (at) =>
    lots.some(({ rings }) => pointInside(at, rings)) ||
    rows.some(([a, b]) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y],
        t = clamp(((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1));
      return Math.hypot(at.x - a.x - dx * t, at.y - a.y - dy * t) < reach;
    });
}
