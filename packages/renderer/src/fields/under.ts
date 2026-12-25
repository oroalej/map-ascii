/** What there is under a place on the farmland, as the ground is drawn there (shader.ts). */
import { lineAt } from './burning';
import { Look, plotLook, type Farm } from './farms';
import { Front, lanesOf, reach } from './fronts';
import type { Plot, Spot } from './land';

/** What covers a farm there, in its own coordinates; nothing where no plot is on farmland. */
export function lookAt(farm: Farm, at: Spot, time: number | undefined): Look | undefined {
  const holds = (plot: Plot) =>
    at.every((v, axis) => v >= plot.at[axis]! && v < plot.at[axis]! + plot.size[axis]!);
  if (farm.home && holds(farm.home)) return Look.yard;
  const index = farm.order.findIndex(holds);
  const plot = farm.order[index];
  if (!plot) return undefined;
  const { before, after, front, corner, lane, done } = plotLook(farm, plot, index, time);
  const { size } = plot;
  const [x, y] = [0, 1].map((axis) => {
    const into = at[axis]! - plot.at[axis]!;
    return corner[axis] ? size[axis]! - into : into;
  }) as [number, number];
  let there = done > 0.5;
  if (front === Front.flow) there = Math.hypot(x / size[0], y / size[1]) < reach(done);
  else if (front === Front.lanes && after === Look.burnt) there = x < lineAt(done, size[0]);
  else if (front === Front.lanes) {
    const { count, wide } = lanesOf(size, lane);
    const mine = Math.min(count - 1, Math.floor(y / wide));
    there = mine + (mine & 1 ? 1 - x / size[0] : x / size[0]) < done * count;
  }
  return there ? after : before;
}

/** What answers a click there: water ripples, standing crops part, and bare ground lies still. */
export type Under = 'water' | 'crop' | 'earth';
const UNDER: Partial<Record<Look, Under>> = {
  [Look.water]: 'water',
  [Look.seedlings]: 'water',
  [Look.soaked]: 'earth',
  [Look.mud]: 'earth',
  [Look.stubble]: 'earth',
  [Look.ridges]: 'earth',
  [Look.stalks]: 'earth',
  [Look.trash]: 'earth',
  [Look.yard]: 'earth',
  [Look.burnt]: 'earth',
};
export const underOf = (look: Look): Under => UNDER[look] ?? 'crop';
