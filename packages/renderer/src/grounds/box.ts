/** What stands on a ground as boxes and drums, each as high as it is, on a list of what leans with the map (drawings/upright.ts). */
import type { Uprights } from '../drawings/upright';
import type { Ground, Spot } from '../fields/land';
import { plus } from '../fields/way';

/** Meters east and south, as the ground has them, on a list. */
export const putter = (list: Uprights, ground: Ground) => (at: Spot, high: number) =>
  list.at(ground.lngLat(at), high);
export type Put = ReturnType<typeof putter>;
/** To the right of a way. */
export const across = ([x, y]: Spot): Spot => [-y, x];

export type Block<Name> = {
  at: Spot;
  way: Spot;
  long: number;
  wide: number;
  high: number;
  /** How high it begins: on a roof, for one. */
  on?: number;
  ink: number;
  side: Name;
  lid: Name;
  /** Its picture repeats every so many m; else it is stretched over each side. */
  every?: number;
};

/** A box whose `long` side lies along `way`: its four walls and its lid. */
export function box<Name extends string>(
  list: Uprights<Name>,
  put: Put,
  { at, way, long, wide, high, on = 0, ink, side, lid, every }: Block<Name>,
) {
  const over = across(way);
  const [a, b, c, d] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => plus(plus(at, way, (u! * long) / 2), over, (v! * wide) / 2)) as [Spot, Spot, Spot, Spot]; // prettier-ignore
  const look = { ink, ...(every && { every }) };
  for (const [from, to] of [
    [a, b],
    [b, c],
    [c, d],
    [d, a],
  ] as const)
    list.sheet(put(from, on), put(to, on), put(from, on + high), { front: side, ...look });
  list.sheet(put(a, on + high), put(b, on + high), put(d, on + high), { front: lid, ...look });
}

/** How many flat walls a drum is of. */
const STAVES = 8;
/** A round one, which `long` is all the way across: a silo or a tank. From so close by that its rim is a ring of its own it has no lid. */
export function drum<Name extends string>(
  list: Uprights<Name>,
  put: Put,
  { at, long, high, on = 0, ink, side, lid }: Omit<Block<Name>, 'way' | 'wide' | 'every' | 'lid'> & { lid?: Name }, // prettier-ignore
) {
  const rim = Array.from({ length: STAVES }, (_, i): Spot => {
    const turn = (2 * Math.PI * i) / STAVES;
    return plus(at, [Math.cos(turn), Math.sin(turn)], long / 2);
  });
  rim.forEach(
    (from, i) =>
    list.sheet(put(from, on), put(rim[(i + 1) % STAVES]!, on), put(from, on + high), { front: side, ink }), // prettier-ignore
  );
  if (!lid) {
    rim.forEach((from, i) => list.line(put(from, on + high), put(rim[(i + 1) % STAVES]!, on + high), { ink })); // prettier-ignore
    return;
  }
  const corner = (x: number, y: number) => put(plus(at, [x, y], long / 2), on + high);
  list.sheet(corner(-1, -1), corner(1, -1), corner(-1, 1), { front: lid, ink });
}
