/** What stands at a factory or along a farm's barns (`<city>.grounds.json` `Works`), put on a list of what leans with the map (drawings/upright.ts). */
import type { Works, WorksThing } from '@atlas/shared';
import type { Uprights } from '../../drawings/upright';
import type { Ground, Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { hashString, sample } from '../../life/random';
import { lerp } from '../../math';
import { Moves } from '../../shaders/drawings/streets';
import { box, drum, putter, type Put } from '../box';
import type { WorksPicture } from './pictures';

type List = Uprights<WorksPicture>;
/** What a thing without a color of its own is painted: a silo, a stack's pipe, and crates, some of which are others. */
const INK = { silo: 0xc6d0d8, pipe: 0xa9b1c2, fan: 0xe9eff4, heap: 0xa3a8ae, bin: 0xd9a441, belt: 0x8f98a3, crates: [0xd23a34, 0xd23a34, 0x4fa85a, 0xe0b040] } as const; // prettier-ignore
/** How high a fan stands on its roof, m, and how long one crate is. */
const FAN = 0.5;
const CRATE = 1.2;
/** A heap has so many sides; how dark the one away from the sun is and how light the one toward it; and what lies on them, by the way they run down: west and east, and on round by south. */
const SLOPES = 16;
const SIDES = [0.42, 1.2] as const;
const RUNS = ['level', 'falls', 'steep', 'climbs'] as const satisfies readonly WorksPicture[];
/** What lies on a belt is so far apart, m, and that repeats after so many. */
const LUMPS = { apart: 0.9, looks: 3 } as const;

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
/** `runs`: somebody works there, so that its belts do. */
export function raiseWorks(
  list: List,
  { id, things }: Works,
  ground: Ground,
  detail: Detail,
  runs: boolean,
) {
  const put = putter(list, ground),
    seed = hashString(id) >>> 0;
  for (const [n, thing] of things.entries())
    if (thing.kind === 'belt') {
      if (detail !== 'far') carry(list, put, thing, ground, runs);
    } else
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
  } else if (kind === 'heap') pile(list, put, thing, at, way);
  else if (detail === 'far') return;
  else if (kind === 'bin')
    box(list, put, { at, way, long, wide, high, on, ink: paint ?? INK.bin, side: 'casing', lid: 'grid', every: 2 }); // prettier-ignore
  else if (kind === 'fan')
    list.stamp(put(at, on + FAN), 'fan', { ink: INK.fan, on: -1, moves: Moves.spins, seed: Math.floor(dice * 32), looks: 2 }); // prettier-ignore
  else if (kind === 'vent') {
    list.line(put(at, on), put(at, on + high), { ink: paint ?? INK.pipe, thick: true });
    list.stamp(put(at, on + high + 0.1), 'mouth', { on: -1 });
  }
}

const shade = (ink: number, by: number) =>
  [16, 8, 0].reduce(
    (all, at) => all | (Math.min(255, Math.round(((ink >> at) & 255) * by)) << at),
    0,
  );

/** What was poured from a belt or a truck: from its ridge it runs down to all sides, light where the sun of the map's roofs is. */
function pile(
  list: List,
  put: Put,
  { long, wide, high, on, paint = INK.heap }: WorksThing,
  at: Spot,
  way: Spot,
) {
  const [r, half] = [wide / 2, Math.max(0, long - wide) / 2],
    across: Spot = [-way[1], way[0]],
    place = (u: number, v: number): Spot => plus(plus(at, way, u), across, v);
  // Round its foot, each with the end of the ridge that it lies below.
  const foot = Array.from({ length: SLOPES }, (_, i) => {
    const turn = (2 * Math.PI * (i + 0.5)) / SLOPES,
      end = Math.cos(turn) < 0 ? -half : half;
    return { end, at: place(end + r * Math.cos(turn), r * Math.sin(turn)) };
  });
  for (const [i, from] of foot.entries()) {
    const to = foot[(i + 1) % SLOPES]!;
    const down = unit(less(plus(from.at, to.at), plus(place(from.end, 0), place(to.end, 0))));
    const sun = (1 - (down[0] + down[1]) / Math.SQRT2) / 2;
    const ink = shade(paint, lerp(SIDES[0], SIDES[1], sun));
    const runs = RUNS[Math.round((4 * Math.atan2(down[1], down[0])) / Math.PI + 4) % 4]!;
    const [a, b, top] = [put(from.at, on), put(to.at, on), put(place(from.end, 0), on + high)];
    list.facet(a, b, top, runs, ink);
    // Along the ridge a side has four corners.
    if (from.end !== to.end) list.facet(put(place(to.end, 0), on + high), top, b, runs, ink);
  }
}

/** A belt between its two rails, with what it carries on its way up. */
function carry(
  list: List,
  put: Put,
  { at: [lng, lat], to, wide, high, on, paint = INK.heap }: WorksThing,
  ground: Ground,
  runs: boolean,
) {
  const from = ground.meters([lng, lat]), end = ground.meters(to!), [x, y] = [end[0] - from[0], end[1] - from[1]], far = Math.hypot(x, y); // prettier-ignore
  const spot = (t: number, off = 0): Spot => [from[0] + x * t - (y / far) * off, from[1] + y * t + (x / far) * off]; // prettier-ignore
  for (const side of [wide / 2, -wide / 2])
    list.line(put(spot(0, side), on), put(spot(1, side), high), { ink: INK.belt });
  const lumps = Math.floor(far / LUMPS.apart);
  for (let i = 0; i <= lumps; i++) {
    const t = i / lumps, seed = LUMPS.looks * lumps - i; // prettier-ignore
    list.stamp(put(spot(t), lerp(on, high, t) + 0.1), 'lump', { ink: paint, on: -1, ...(runs ? { moves: Moves.spins, seed: seed % LUMPS.looks, looks: LUMPS.looks } : { look: seed % LUMPS.looks }) }); // prettier-ignore
  }
}
