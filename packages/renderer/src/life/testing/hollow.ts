/** Water in one deep hollow at a place of a test's choice, with dry ground all round it. */
import { project } from '../../camera';
import { tileToLngLat } from '../../raster/geometry';
import type { TileId } from '../../tiles';
import { depthAt, lowAt, WADE, type Flood } from '../flood';
import type { Meters } from '../sky';

/** From its middle until everything is dry, and how much of that lies deep all along a street, m. */
export const HOLLOW = { dry: 60, deep: 12 } as const;
const around = (at: Meters, far: number): Meters[] =>
  Array.from({ length: 24 }, (_, i) => {
    const angle = (i / 24) * 2 * Math.PI;
    return [at[0] + far * Math.cos(angle), at[1] + far * Math.sin(angle)];
  });

/** Where the lie of the land has such a place: it is moved there by moving what it is measured from. */
function find(level: number): Meters {
  for (let i = 0; i < 40_000; i++) {
    const at: Meters = [(i % 200) * 20, Math.floor(i / 200) * 20];
    const lowlands = [{ at, radius: HOLLOW.dry }];
    const depth = (p: Meters) => depthAt(lowAt(p, lowlands), level);
    if (
      depth(at) > WADE.light + 0.06 &&
      around(at, HOLLOW.deep).every((p) => depth(p) > WADE.light + 0.02) &&
      [1, 1.3, 1.7, 2.2].every((far) => around(at, far * HOLLOW.dry).every((p) => depth(p) < 0))
    )
      return at;
  }
  throw new Error('No such hollow');
}

export function hollowAt(tile: TileId, place: { x: number; y: number }, level = 0.4): Flood {
  const at = find(level);
  const [x, y] = project(...tileToLngLat(tile, place), 0);
  const meters = 40_000_000 / 512;
  return {
    level,
    anchor: { point: [x - at[0] / meters, y - at[1] / meters], meters, seed: 0 },
    lowlands: [{ at, radius: HOLLOW.dry }],
  };
}
