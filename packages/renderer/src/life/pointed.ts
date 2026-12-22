/** Who the pointer is on. */
import { SUB } from '../glyphs/select';
import { cellAt } from '../grid';
import { agentAt } from './describe';
import type { VisibleAgent } from './simulate';
import type { LifeSurfaceFrame } from './surface-visibility';

export type Pointed = {
  agent: VisibleAgent | null;
  /** The cell, and the part of it, where they are to be seen: the pointer's own if no one is. */
  col: number;
  row: number;
  sx: number;
  sy: number;
};

const part = (at: number, cell: number, count: number) =>
  Math.min(count - 1, Math.max(0, Math.floor((at - cell) * count)));

/**
 * The agent in the pointed cell, or else the nearest within `reach`. Agents are drawn in whole
 * characters (drawings/agents.ts), which are larger than the cells that say who is where, so the
 * pointer can be on a drawing and yet beside its cells.
 */
export function pointedAgent(
  point: readonly [number, number],
  { owners, agents, targets, dpr, grid, reach }: LifeSurfaceFrame,
): Pointed {
  const [x, y] = cellAt(point, dpr, grid);
  const at = (col: number, row: number): Pointed => ({
    agent: agentAt(owners, targets.cols, targets.rows, agents, [col, row]),
    col,
    row,
    sx: part(x, col, SUB.cols),
    sy: part(y, row, SUB.rows),
  });
  const own = at(Math.floor(x), Math.floor(y));
  if (own.agent || !reach) return own;
  let nearest = own,
    least = 1;
  for (let row = Math.floor(y - reach[1]); row <= y + reach[1]; row++)
    for (let col = Math.floor(x - reach[0]); col <= x + reach[0]; col++) {
      const off = Math.hypot((col + 0.5 - x) / reach[0], (row + 0.5 - y) / reach[1]);
      if (off >= least) continue;
      const near = at(col, row);
      if (near.agent) [nearest, least] = [near, off];
    }
  return nearest;
}
