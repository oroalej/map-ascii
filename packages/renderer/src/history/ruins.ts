/**
 * What bombs or a fire left of a building of another year (`building=ruins`): pieces of its walls
 * with gaps between them, and no roof. The outline has a source; which pieces stand is illustration.
 */
import type { TilePoint } from '../raster/tile-space';
import { scatter } from './houses';

export const RUINS = 'building=ruins';
/** A piece of wall, m, how thick it draws so its characters hold together, and how many stand. */
const WALL = { piece: 6, thick: 3, stands: 0.7 } as const;

/** A closed ring's walls, inside it, as rings of their own; `meter` is in tile units. */
export function brokenWalls(ring: readonly TilePoint[], meter: number, id: string): TilePoint[][] {
  let area = 0;
  for (let i = 1; i < ring.length; i++)
    area += ring[i - 1]!.x * ring[i]!.y - ring[i]!.x * ring[i - 1]!.y;
  const inward = (area > 0 ? 1 : -1) * WALL.thick * meter;
  const walls: TilePoint[][] = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!,
      b = ring[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    const pieces = Math.max(1, Math.round(length / (WALL.piece * meter)));
    for (let j = 0; j < pieces; j++) {
      if ((scatter(`${id}/${i}-${j}`) & 63) / 64 >= WALL.stands) continue;
      const from = (j / pieces) * length,
        to = ((j + 1) / pieces) * length;
      const corner = (along: number, deep: number) => ({
        x: a.x + dx * along - dy * deep,
        y: a.y + dy * along + dx * deep,
      });
      walls.push([
        corner(from, 0),
        corner(to, 0),
        corner(to, inward),
        corner(from, inward),
        corner(from, 0),
      ]);
    }
  }
  return walls;
}
