/** Who the pointer is on. */
import { SUB } from '../glyphs/select';
import { cellAt } from '../grid';
import { agentAt } from './describe';
import type { VisibleAgent } from './simulate';
import type { LifeSurfaceFrame } from './surface-visibility';

/**
 * Whether an agent is over the trees and everybody: a bird or a kite. A chicken keeps to the ground, and
 * a kite in someone's hand is down there with them.
 */
export const isAloft = ({ kind, fowl, kite }: VisibleAgent) =>
  kind === 'bird' && !fowl && !kite?.held;

/** Who floats, where they are on water. */
export const isAfloat = ({ kind, aboard, floats }: VisibleAgent) =>
  kind === 'boat' || !!aboard || !!floats;

export type Pointed = {
  agent: VisibleAgent | null;
  /** The cell, and the part of it, where they are to be seen: the pointer's own if no one is. */
  col: number;
  row: number;
  sx: number;
  sy: number;
};

/** A parasol on the screen: its middle and half its size, canvas px, a little more than it covers. */
type Parasol = { at: readonly [number, number]; reach: readonly [number, number] };
const parasols = new WeakMap<object, Map<number, Parasol>>();
/**
 * Where the parasols in the picture on these targets are, by the `inspectionId` of whose they are:
 * far enough ahead of a small cart that no cell of theirs is near. drawings/agents.ts writes it.
 */
export function parasolsOn(targets: object): Map<number, Parasol> {
  let found = parasols.get(targets);
  if (!found) parasols.set(targets, (found = new Map<number, Parasol>()));
  return found;
}

/** Whose body is seen at a place of the picture, canvas px, by `inspectionId`, and how high up that counts as. */
type Standing = (at: readonly [number, number]) => { id: number; high: number } | undefined;
/**
 * The same for those who stand up on a map that leans: they are seen away from the cells that say who
 * is where. drawings/stand/up.ts writes it, by the targets it was drawn for.
 */
export const standingOn = new WeakMap<object, Standing>();

/**
 * Whether someone goes over the map's names, not under them: vehicles do, and so do those on foot
 * at something that happens in the street, as they are part of it (drawings/agents.ts).
 */
export const overNames = ({ kind, vehicle, stays }: VisibleAgent) =>
  kind === 'train' || (!!vehicle && kind !== 'boat') || !!stays;
/** Whether a name lies over whoever is at a point. */
export function nameHides(point: readonly [number, number], frame: LifeSurfaceFrame): boolean {
  if (!frame.labelsCover(point)) return false;
  const { agent } = pointedAgent(point, frame);
  return !agent || !overNames(agent);
}

const part = (at: number, cell: number, count: number) =>
  Math.min(count - 1, Math.max(0, Math.floor((at - cell) * count)));

/**
 * The agent in the pointed cell, or else whose parasol is there, or the nearest within `reach`.
 * Agents are drawn in whole characters (drawings/agents.ts), which are larger than the cells that
 * say who is where, so the pointer can be on a drawing and yet beside its cells. Whoever is behind
 * a building that leans isn't there to be pointed at.
 */
export function pointedAgent(
  point: readonly [number, number],
  { owners, agents, targets, dpr, grid, reach, hidden, river, conceals }: LifeSurfaceFrame,
): Pointed {
  // On a river under the streets, whoever is where the water lies that is seen there.
  const water = river?.(point);
  const [x, y] = cellAt(water ?? point, dpr, grid);
  const at = (col: number, row: number, seen = false): Pointed => {
    const [sx, sy] = [part(x, col, SUB.cols), part(y, row, SUB.rows)];
    const agent = agentAt(owners, targets.cols, targets.rows, agents, [col, row]);
    const gone =
      agent &&
      (conceals?.(agent) ||
        (!seen &&
          hidden &&
          !isAloft(agent) &&
          (hidden(point) ||
            hidden([
              ((col + (sx + 0.5) / SUB.cols) * grid.cellWidth - grid.shiftX) / dpr,
              ((row + (sy + 0.5) / SUB.rows) * grid.cellHeight - grid.shiftY) / dpr,
            ]))));
    return { agent: gone ? null : agent, col, row, sx, sy };
  };
  const own = at(Math.floor(x), Math.floor(y));
  /**
   * The nearest of somebody's cells, or a tree over the first one would hide them all; `seen`, they are
   * known to be in front of whatever leans there.
   */
  const nearestOf = (id: number, seen = false) => {
    const owner = agents.findIndex(({ inspectionId }) => inspectionId === id) + 1;
    let [beside, least] = [own, Infinity];
    for (let i = owner ? owners.indexOf(owner) : -1; i >= 0; i = owners.indexOf(owner, i + 1)) {
      const [col, row] = [i % targets.cols, Math.floor(i / targets.cols)];
      const off = Math.hypot(col + 0.5 - x, row + 0.5 - y);
      if (off < least) [beside, least] = [at(col, row, seen), off];
    }
    return beside;
  };
  const up = standingOn.get(targets)?.([point[0] * dpr, point[1] * dpr]);
  if (up && !hidden?.(point, up.high)) {
    const theirs = nearestOf(up.id, true);
    if (theirs.agent) return theirs;
  }
  if (water === null) return { ...own, agent: null };
  if (own.agent || !reach) return own;
  for (const [id, parasol] of parasolsOn(targets)) {
    const [across, down] = [0, 1].map(
      (i) => (point[i]! * dpr - parasol.at[i]!) / parasol.reach[i]!,
    );
    if (Math.hypot(across!, down!) >= 1) continue;
    const beside = nearestOf(id);
    if (beside.agent) return beside;
  }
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
