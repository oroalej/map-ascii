/**
 * Who of the laid out instances is to be seen.
 */
import { CellBit } from '../../life/config';
import { Flag } from '../../shaders/drawings/agents';
import { isBlinker, Role } from '../stamps';
import {
  count,
  covered,
  drawn,
  flagsOf,
  folk,
  isParkedCar,
  lights,
  list,
  lowest,
  MARGIN,
  order,
  OWN,
  placeOf,
  rides,
  solid,
  stands,
  taken,
  vapor,
} from './list';
import { STRIDE } from './sheet';

/** The instance whose vehicle or stall each character of the screen is, plus one. */
let bodies = new Uint32Array(0);

/**
 * Who of the frame's instances shows, in the order to draw them; and the vehicles to draw once more
 * `over` the people who are partly under them, or who crowd round one with its beacon on. Whoever has
 * their middle under one is not to be seen, and nor is who would be only scraps between others. Of
 * those who are `standing` up, only the first are not: the rest are in front of each other, or behind.
 */
export function shown(slots: readonly [number, number], standing = false) {
  const [wide, tall] = slots;
  if (bodies.length < taken.length) bodies = new Uint32Array(taken.length);
  bodies.fill(0);
  const gone = new Set<number>(),
    over = new Set<number>();
  const front = Array.from(order.subarray(0, count), (at) => at % 65536).reverse();
  const apart = new Set(folk.map(({ from }) => from));
  /** Each character of an instance that is on the screen, by its place there. */
  const each = (one: number, visit: (place: number) => void) => {
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = placeOf(one);
    for (let at = 0; at < cols * rows; at++) {
      const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
      if (cells[at * 2 + 1]! <= Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
      // Nobody is under a blinker, or they would come and go with it.
      if (!isBlinker(drawn[one]!, at)) visit(r * wide + c);
    }
  };
  for (const vehicles of [true, false]) {
    taken.fill(0);
    for (const one of front) {
      const flags = flagsOf(one);
      // Birds are over everybody, and what lies flat is under them.
      if (solid[one] !== vehicles || flags & CellBit.bird || lowest[one]) continue;
      if (flags & Flag.whole && !(flags & Flag.bare)) {
        const { cols, rows } = drawn[one]!;
        const [col, row] = placeOf(one);
        const who = [drawn[one]!, col, row, slots] as const;
        const [c, r] = [col + (cols >> 1), row + (rows >> 1)];
        const under = !vehicles && c >= 0 && r >= 0 && c < wide && r < tall && bodies[r * wide + c];
        // A vehicle beside another one is told from it without a margin (glide.ts `hide`), and so
        // are those who stand together for a while.
        const beside = vehicles && !stands[one] && flags & CellBit.vehicle;
        const alone = beside || apart.has(one) || isParkedCar(flags) ? OWN : MARGIN;
        if (under || (!standing && covered(...who, alone) >= 0.5)) {
          gone.add(one);
          continue;
        }
        covered(...who);
      }
      if (vehicles) {
        if (!lights[one]) each(one, (place) => (bodies[place] ||= one + 1));
      } else each(one, (place) => bodies[place] && over.add(bodies[place] - 1));
    }
  }
  // It is over everybody, but for those who are there for a while.
  const middle = (one: number, i: 0 | 1) =>
    list[one * STRIDE + i]! + list[one * STRIDE + 4 + i]! / 2;
  for (const one of vapor)
    if (
      folk.some(
        ({ from }) =>
          !gone.has(from) &&
          Math.abs(middle(one, 0) - middle(from, 0)) < 1 &&
          Math.abs(middle(one, 1) - middle(from, 1)) < 1,
      )
    )
      // prettier-ignore
      gone.add(one);
  const kept = front.filter((one) => !gone.has(one)).reverse();
  // From afar the margins of the people around it would leave little of one with its beacon on.
  const lit = (one: number) => solid[one] && !!((flagsOf(one) >> Flag.beacon) & 15);
  const twice = (one: number) => over.has(one) || over.has(rides[one]!) || lit(one);
  return { gone, kept, over: standing ? [] : kept.filter(twice) };
}
