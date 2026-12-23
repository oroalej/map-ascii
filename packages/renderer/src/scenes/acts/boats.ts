import type { Act } from '../act';
import { convoy, isFar } from '../crafts';
import { boatOf, launch, wake } from '../vessels';

export const boats: Act<'boats'> = (stage, act, time, seed) => {
  const boat = boatOf(act.craft);
  const { length, beam } = boat;
  const route = stage.route(act.path);
  // However close they are to follow each other, none lies on top of the next.
  const gap = Math.max(act.gap ?? 0, length * 1.25);
  const fleet = convoy(route, { ...act, speed: act.speed ?? 3 }, gap, length * 0.9, time);
  // All wakes first: a boat lies over those of the ones before it.
  if (!isFar(stage, length))
    for (const { gone, pace } of fleet) wake(stage, route, gone - length / 2, beam / 2, pace);
  for (const { gone, pace, n } of fleet)
    launch(stage, boat, { route, gone, pace, own: seed * 64 + n });
};
