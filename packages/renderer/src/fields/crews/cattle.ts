/**
 * Cattle on their grass (SPEC.md §4 "Rice plots"): side by side they eat their way across a plot, just
 * where the ground turns from long grass to short (farms.ts `WORK.graze`), and walk over to the next.
 * Now and then one looks up. By night and in a storm they lie where they were.
 *
 * Where they are is a sum over the farm and its clock; only a click is remembered.
 */
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { LngLat } from '../../wildlife/scene';
import { inside } from '../../wildlife/plane';
import { cornerOf, shiftOf, WORK, type Farm } from '../farms';
import { laneAt } from '../fronts';
import { along, inFarm, lengthOf, wayRound, type Plot, type Spot } from '../land';
import { farmsWith, hailReach, stand, type Crew, type FieldScene, type Harvest } from '../scene';
import { answered, COW, cowOn } from './cow';

const HERD = {
  /** How many there are at the least and the most, and how much of the plot's side stays free, m. */
  cows: [4, 6],
  edge: 3,
  /** So far they stay from either end of it, where a hedge may stand, m. */
  ends: 2.6,
  /** How far behind the longest grass they stand, m, and how much further some. */
  back: 1.1,
  strays: 1.6,
  /** They move up a step at a time: so far, m, and so quickly, m/s. */
  step: 0.7,
  goes: 0.4,
} as const;
const Dice = { cows: 601, place: 603, at: 605 } as const;

const { lane: LANE, walk: WALK } = WORK.graze;

/** Where the cow at `row` 0-1 of the herd is when a plot is `done` 0-1, and which way it heads. */
function placeIn(farm: Farm, plot: Plot, done: number, row: number, id: number) {
  const corner = cornerOf('graze', plot);
  const { way, along: worked } = laneAt(plot.size, LANE, corner, done);
  // A step, and then it stays there for a while; no two at the same time.
  const phase = sample(id, 0, Dice.at);
  const at = worked / HERD.step + phase,
    steps = Math.floor(at);
  const seconds = (WORK.graze.seconds - WALK) * (HERD.step / plot.size[0]);
  const into = Math.min(1, ((at - steps) * seconds * HERD.goes) / HERD.step);
  const gone = Math.max(0, (steps - 1 + into - phase + 1) * HERD.step - HERD.back - HERD.strays * sample(id, 1, Dice.place)); // prettier-ignore
  const deep = Math.min(plot.size[0] - HERD.ends, Math.max(HERD.ends, gone));
  const from = way > 0 ? plot.at[0] : plot.at[0] + plot.size[0];
  const across = HERD.edge + row * (plot.size[1] - 2 * HERD.edge);
  return {
    at: [from + way * deep, plot.at[1] + across + (sample(id, 2, Dice.place) - 0.5) * 1.4] as Spot,
    way,
    moves: into < 1 && deep === gone && done > 0 && done < 1,
  };
}

/** What a cow does at a moment of the farm's clock. */
export function cowAt(farm: Farm, i: number, n: number, time: number) {
  const { order, seed } = farm;
  const id = drawSeedOf(seed, 40 + i);
  const { turn, since, done } = shiftOf(farm, 'graze', time);
  const row = n > 1 ? i / (n - 1) : 0.5;
  const here = placeIn(farm, order[turn]!, done, row, id);
  if (since >= WALK) return { id, ...here, way: [here.way, 0] as Spot };
  // Over from the last plot, along the row they are in.
  const was = placeIn(farm, order[(turn + order.length - 1) % order.length]!, 1, row, id);
  const path = wayRound(farm, was.at, here.at);
  const far = lengthOf(path);
  const { at, way } = along(path, (far * since) / WALK);
  return { id, at, way: far > 1 ? way : ([here.way, 0] as Spot), moves: true };
}
export const herdOf = ({ seed }: Farm, crowd = 1) => {
  const [least, most] = HERD.cows;
  const n = least + Math.floor(sample(seed, 0, Dice.cows) * (most - least + 1));
  return Math.max(2, Math.ceil(n * Math.min(1, crowd)));
};

export class Cattle implements Crew {
  private poked: LngLat | undefined;
  /** When each was clicked, s. */
  private clicked = new Map<number, number>();

  update(scene: FieldScene): Harvest {
    const { clock, ground, wide, minutes, worked } = scene;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    for (const [id, at] of this.clicked)
      if (clock < at || clock > at + COW.minds) this.clicked.delete(id);
    if (wide > COW.far) return {};
    const added: VisibleAgent[] = [];
    let nearest = hailReach(wide) + 0.8,
      hit: VisibleAgent | undefined;
    for (const farm of farmsWith(scene, 'graze')) {
      const n = herdOf(farm, scene.crowd);
      const out = scene.out(farm);
      for (let i = 0; i < n; i++) {
        const { id, at, way, moves } = cowAt(farm, i, n, worked(farm));
        const place = stand(ground, farm, at, way);
        if (!inside(scene.bounds, [place.lng, place.lat], 4)) continue;
        const cow = cowOn(place, { id, clock, out, moves, looks: this.clicked.has(id) });
        added.push(cow);
        if (!click) continue;
        const [x, y] = inFarm(farm, at);
        const far = Math.hypot(x - click[0], y - click[1]);
        if (far < nearest) [nearest, hit] = [far, cow];
      }
    }
    if (hit) this.clicked.set(hit.drawSeed!, clock);
    added.forEach((cow, i) => {
      const at = this.clicked.get(cow.drawSeed!);
      if (at === undefined) return;
      added[i] = answered(cow, at, minutes);
    });
    return { added };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.clicked.clear();
  }
}
