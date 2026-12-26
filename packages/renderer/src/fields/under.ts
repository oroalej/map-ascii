/** What there is under a place on the farmland, as the ground is drawn there (shader.ts). */
import { lineAt } from './burning';
import { Look, plotLook, toneOf, type Farm } from './farms';
import { Front, lanesOf, reach } from './fronts';
import type { Plot, Spot } from './land';
import { tallOf } from './stand/heights';

const holds = (plot: Plot, at: Spot) =>
  at.every((v, axis) => v >= plot.at[axis]! && v < plot.at[axis]! + plot.size[axis]!);

const idleAt = ({ idle }: Farm, at: Spot) => idle?.find((plot) => holds(plot, at));

/** What covers a farm there, in its own coordinates; nothing where no plot is on farmland. */
export function lookAt(farm: Farm, at: Spot, time: number | undefined): Look | undefined {
  if (farm.home && holds(farm.home, at)) return Look.yard;
  const index = farm.order.findIndex((plot) => holds(plot, at));
  const plot = farm.order[index] ?? idleAt(farm, at);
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

/** How high it stands there where the map leans (stand/), m, as long as no gust lays it over. */
export function tallAt(farm: Farm, at: Spot, time: number | undefined): number | undefined {
  const look = lookAt(farm, at, time);
  const plot = farm.order.find((plot) => holds(plot, at)) ?? idleAt(farm, at);
  return look === undefined ? undefined : plot ? tallOf(look, toneOf(farm, plot)) : 0;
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
