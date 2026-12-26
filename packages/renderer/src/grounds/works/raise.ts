/** What stands at a factory or along a farm's barns (`<city>.grounds.json` `Works`), put on a list of what leans with the map (drawings/upright.ts). */
import type { Works, WorksThing } from '@atlas/shared';
import type { Uprights } from '../../drawings/upright';
import type { Ground, Spot } from '../../fields/land';
import { hashString, sample } from '../../life/random';
import { lerp } from '../../math';
import { Moves } from '../../shaders/drawings/streets';
import { box, drum, putter, type Put } from '../box';
import type { WorksPicture } from './pictures';

type List = Uprights<WorksPicture>;
/** What a thing without a color of its own is painted: a silo, a stack's pipe, and crates, some of which are others. */
const INK = { silo: 0xc6d0d8, pipe: 0xa9b1c2, fan: 0xe9eff4, crates: [0xd23a34, 0xd23a34, 0x4fa85a, 0xe0b040] } as const; // prettier-ignore
/** How high a fan stands on its roof, m, and how long one crate is. */
const FAN = 0.5;
const CRATE = 1.2;

/** Where each of a row is, m; by itself it is a row of one. */
export function placesOf({ at: [lng, lat], to, many = 1 }: WorksThing, ground: Ground): Spot[] {
  const from = ground.meters([lng, lat]), end = to ? ground.meters(to) : from; // prettier-ignore
  return Array.from({ length: many }, (_, i): Spot => {
    const t = many > 1 ? i / (many - 1) : 0;
    return [lerp(from[0], end[0], t), lerp(from[1], end[1], t)];
  });
}

/** From afar there is only what is large, and from close by a silo has a rim and a hatch. */
export type Detail = 'far' | 'plain' | 'close';
export function raiseWorks(list: List, { id, things }: Works, ground: Ground, detail: Detail) {
  const put = putter(list, ground),
    seed = hashString(id) >>> 0;
  for (const [n, thing] of things.entries())
    for (const [i, at] of placesOf(thing, ground).entries())
      raiseOne(list, put, thing, at, detail, sample(seed, n, i));
}

function raiseOne(list: List, put: Put, thing: WorksThing, at: Spot, detail: Detail, dice: number) {
  const { kind, long, wide, high, on, paint } = thing,
    way: Spot = [Math.cos(thing.at[2]), Math.sin(thing.at[2])];
  if (kind === 'silo') {
    const ink = paint ?? INK.silo,
      close = detail === 'close';
    drum(list, put, { at, long, high, on, ink, side: 'steel', ...(!close && { lid: 'cone' }) });
    if (close) list.stamp(put(at, on + high + 0.1), 'hatch', { ink, on: -1 });
  } else if (kind === 'crates') {
    const ink = paint ?? INK.crates[Math.floor(dice * INK.crates.length)]!;
    box(list, put, { at, way, long, wide, high, on, ink, side: 'slats', lid: 'crates', every: CRATE }); // prettier-ignore
  } else if (detail === 'far') return;
  else if (kind === 'fan')
    list.stamp(put(at, on + FAN), 'fan', { ink: INK.fan, on: -1, moves: Moves.spins, seed: Math.floor(dice * 32), looks: 2 }); // prettier-ignore
  else if (kind === 'vent') {
    list.line(put(at, on), put(at, on + high), { ink: paint ?? INK.pipe, thick: true });
    list.stamp(put(at, on + high + 0.1), 'mouth', { on: -1 });
  }
}
