import type { Act } from '../act';
import { convoy, sizeOf } from '../crafts';
import { BOATS, wake } from '../vessels';

export const boats: Act<'boats'> = (stage, act, time, seed) => {
  const { draw, length, least, wake: half } = BOATS[act.craft];
  const route = stage.route(act.path);
  const size = sizeOf(stage, length, least);
  const long = length * size;
  // However close they are to follow each other, none lies on top of the next.
  const gap = Math.max(act.gap ?? 0, long * 1.25);
  const fleet = convoy(route, { ...act, speed: act.speed ?? 3 }, gap, long * 0.9, time);
  // All wakes first: a boat lies over those of the ones before it.
  for (const { gone, pace } of fleet) wake(stage, route, gone - long / 2, half * size, pace);
  for (const { gone, pace, n } of fleet) draw(stage, { route, gone, pace, own: seed * 64 + n });
};
