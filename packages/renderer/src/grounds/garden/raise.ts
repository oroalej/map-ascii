/**
 * What stands in a garden (layout.ts), on a list of upright pieces: the bushes and the playground on
 * any map, and on one that leans the hedges of the maze too, as high as they are.
 */
import type { Uprights } from '../../drawings/upright';
import type { Ground, Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { letter } from '../../shaders/drawings';
import { GEAR, type GardenPlan } from './layout';
import { MAZE } from './maze';
import type { GardenPicture } from './pictures';

type List = Uprights<GardenPicture>;
const INK = { hedge: 0x6cc95c, top: 0x86dc62, beam: 0xffc23c, leg: 0x4fa8f0, chute: 0xff6a4a, ladder: 0xc8ccd4, dome: 0x5fd08a } as const; // prettier-ignore
/** From one picture of a hedge to the next, m. */
const EVERY = 2.2;
const RAIL = letter('=');

export function raiseGarden(list: List, plan: GardenPlan, ground: Ground, leans: boolean) {
  const put = (at: Spot, high = 0) => list.at(ground.lngLat(at), high);
  if (leans)
    for (const [from, to] of plan.walls) {
      const way = unit(less(to, from));
      const half = MAZE.thick / 2;
      // Two that meet at a corner go into each other.
      const [a, b] = [plus(from, way, -half), plus(to, way, half)];
      const aside: Spot = [-way[1], way[0]];
      const [near, far] = [-half, half].map((off) => [plus(a, aside, off), plus(b, aside, off)] as const) as [readonly [Spot, Spot], readonly [Spot, Spot]]; // prettier-ignore
      const { high } = MAZE;
      for (const [one, next] of [near, far, [near[0], far[0]], [near[1], far[1]]] as const)
        list.sheet(put(one), put(next), put(one, high), { front: 'hedge', ink: INK.hedge, every: EVERY }); // prettier-ignore
      list.sheet(put(near[0], high), put(near[1], high), put(far[0], high), { front: 'hedge', ink: INK.top, every: EVERY }); // prettier-ignore
    }
  for (const at of plan.bushes) list.stamp(put(at, 0.7), 'ball', { on: -1 });
  const { play } = plan;
  if (!play) return;
  const at = ([x, y]: readonly [number, number], u: number, v: number) => play.put([x + u, y + v]);
  const { swings, slide, dome } = GEAR;
  const half = swings.long / 2;
  for (const end of [-half, half])
    for (const foot of [-swings.foot, swings.foot])
      list.line(put(at(swings.at, end, foot)), put(at(swings.at, end, 0), swings.high), { ink: INK.leg }); // prettier-ignore
  list.line(put(at(swings.at, -half, 0), swings.high), put(at(swings.at, half, 0), swings.high), { ink: INK.beam, glyph: RAIL }); // prettier-ignore

  const [back, front, wide] = [-slide.long / 2, slide.long / 2, slide.wide / 2];
  list.sheet(put(at(slide.at, back + 0.8, -wide), slide.high), put(at(slide.at, front, -wide), 0.2), put(at(slide.at, back + 0.8, wide), slide.high), { front: 'chute', ink: INK.chute }); // prettier-ignore
  list.sheet(put(at(slide.at, back, -wide), slide.high), put(at(slide.at, back + 0.8, -wide), slide.high), put(at(slide.at, back, wide), slide.high), { front: 'deck', ink: INK.beam }); // prettier-ignore
  list.sheet(put(at(slide.at, back, -wide)), put(at(slide.at, back, wide)), put(at(slide.at, back, -wide), slide.high), { front: 'rungs', ink: INK.ladder }); // prettier-ignore

  // Bars from the ground over its top to the other side, and a ring round them.
  const many = 8;
  const rim = (i: number, share = 1) =>
    at(dome.at, Math.cos((i * 2 * Math.PI) / many) * dome.wide * share, Math.sin((i * 2 * Math.PI) / many) * dome.wide * share); // prettier-ignore
  for (let i = 0; i < many; i++) {
    list.line(put(rim(i)), put(rim(i, 0.62), dome.high * 0.75), { ink: INK.dome });
    list.line(put(rim(i, 0.62), dome.high * 0.75), put(rim(i + 1, 0.62), dome.high * 0.75), { ink: INK.dome }); // prettier-ignore
    if (i % 2) list.line(put(rim(i, 0.62), dome.high * 0.75), put(at(dome.at, 0, 0), dome.high), { ink: INK.dome }); // prettier-ignore
  }
}
