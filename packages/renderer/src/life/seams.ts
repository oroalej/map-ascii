import { EXTENT } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { frameBetween, masked } from './frames';
import type { Arrival, Mover, TileLife } from './simulate';

export const SEAMS = {
  missingSeconds: 3,
  rejectedSeconds: 8,
  /** A street that is back in its own tile after so many meters never left it, m. */
  brief: 3,
} as const;

/**
 * First ownership boundary along committed exits, without choosing turns or drawing RNG. A corner
 * that only just reaches over the border is none: whoever drives round it stays where it is. Not so
 * where a finer tile covers this one, as nobody moves on below that.
 */
export function seamAhead(life: TileLife, m: Mover, covers: readonly TileId[], reach: number) {
  const { coords, starts } = life.geo;
  const rects = [
    { x0: 0, y0: 0, x1: EXTENT, y1: EXTENT },
    ...covers.map((tile) => {
      const f = frameBetween(tile, life.tile);
      return { x0: f.x, y0: f.y, x1: f.x + EXTENT * f.scale, y1: f.y + EXTENT * f.scale };
    }),
  ];
  const owns = (x: number, y: number) =>
    x >= 0 && x < EXTENT && y >= 0 && y < EXTENT && !masked(life.tile, { x, y }, covers);
  let line = m.line,
    dir = m.dir,
    from = m.from,
    distance = m.d,
    traveled = 0,
    consumed = 0,
    arrival: Arrival = m,
    x = m.x,
    y = m.y;
  const brief = SEAMS.brief * life.perMeter;
  let found: { distance: number; preview: Mover } | undefined;
  for (let n = 0; n < 256 && traveled <= (found ? found.distance + brief : reach); n++) {
    const end = dir === 1 ? starts[line + 1]! - 1 : starts[line]!;
    if (from === end) {
      const exit = life.seamExit(m, line, dir, consumed);
      if (exit === undefined) break;
      const target = life.directedExit(exit, from);
      if (m.vehicle) arrival = life.arrival(m, line, dir, exit);
      consumed++;
      line = exit >> 1;
      dir = exit & 1 ? -1 : 1;
      from = target.vertex;
      distance = 0;
      x = coords[from * 2]!;
      y = coords[from * 2 + 1]!;
      continue;
    }
    const to = from + dir;
    const bx = coords[to * 2]!,
      by = coords[to * 2 + 1]!;
    const dx = bx - x,
      dy = by - y,
      length = Math.hypot(dx, dy);
    if (length > 0) {
      const cuts = [0, 1];
      for (const r of rects) {
        if (dx) for (const edge of [r.x0, r.x1]) cuts.push((edge - x) / dx);
        if (dy) for (const edge of [r.y0, r.y1]) cuts.push((edge - y) / dy);
      }
      cuts.sort((a, b) => a - b);
      for (const t of cuts) {
        const at = traveled + t * length;
        if (t < 0 || t > 1 || at > (found ? found.distance + brief : reach)) continue;
        const probe = t + (0.001 * life.perMeter) / length;
        const px = x + dx * probe,
          py = y + dy * probe;
        if (owns(px, py)) found = undefined;
        if (owns(px, py) || found) continue;
        const covered = masked(life.tile, { x: px, y: py }, covers);
        const heading = { hx: dx / length, hy: dy / length };
        const preview: Mover = {
          ...m,
          ...heading,
          x: px,
          y: py,
          line,
          from,
          dir,
          d: distance + probe * length,
          came: arrival.came,
          chosenLane: arrival.chosenLane,
          laneBefore: arrival.laneBefore,
          entered: arrival.entered,
          next: line === m.line ? m.next : undefined,
          routing: line === m.line || !m.routing ? m.routing : { ...m.routing, plan: undefined },
          junctionRoute:
            consumed && m.junctionRoute
              ? consumed < m.junctionRoute.exits.length
                ? { ...m.junctionRoute, exits: m.junctionRoute.exits.slice(consumed) }
                : undefined
              : m.junctionRoute,
        };
        if (covered) return { distance: at, preview };
        found = { distance: at, preview };
      }
    }
    traveled += length;
    from = to;
    distance = 0;
    x = bx;
    y = by;
  }
  return found;
}
