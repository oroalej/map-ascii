/**
 * Who of the laid out instances is to be seen.
 */
import { CellBit } from '../../life/config';
import { Flag } from '../../shaders/drawings/agents';
import { isBlinker, Role } from '../stamps';
import { dim, fits, gather, lightOf, recall, stayed } from './crowd';
import {
  count,
  covered,
  drawn,
  flagsOf,
  folk,
  isParkedCar,
  KEY,
  lights,
  limbOf,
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
  yields,
} from './list';
import { STRIDE } from './sheet';

/** Whether it is left out where others are in its way. */
const crowds = (one: number) =>
  yields[one]! || (flagsOf(one) & (Flag.whole | Flag.bare)) === Flag.whole;

/** The instance whose vehicle or stall each character of the screen is, plus one. */
let bodies = new Uint32Array(0);

/**
 * Who of the frame's instances shows, in the order to draw them; and the vehicles to draw once more
 * `over` the people who are partly under them, or who crowd round one with its beacon on. Whoever has
 * their middle under one is not to be seen, and nor is who would be only scraps between others. Of
 * those who are `standing` up, only the first are not: the rest are in front of each other, or behind.
 * From one `time` to the next, s, they stay as they are for as long as they can (crowd.ts).
 */
export function shown(slots: readonly [number, number], standing = false, time = 0) {
  const [wide, tall] = slots;
  if (bodies.length < taken.length) bodies = new Uint32Array(taken.length);
  bodies.fill(0);
  const gone = new Set<number>(),
    /** Those who have no room, and are gone in a moment. */
    leaves = new Set<number>(),
    over = new Set<number>();
  const front = Array.from(order.subarray(0, count), (at) => at % KEY).reverse();
  const apart = new Set(folk.map(({ from }) => from));
  /** Each character of an instance that is on the screen, by its place there. */
  const each = (one: number, visit: (place: number) => void) => {
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = placeOf(one);
    for (let j = 0, at = 0; j < rows; j++) {
      const r = row + j;
      for (let i = 0; i < cols; i++, at++) {
        const role = cells[at * 2 + 1]!,
          c = col + i;
        if (role <= Role.clear || role === Role.trail) continue;
        if (c < 0 || r < 0 || c >= wide || r >= tall) continue;
        // Nobody is under a blinker, or they would come and go with it.
        if (!isBlinker(drawn[one]!, at)) visit(r * wide + c);
      }
    }
  };
  gather(time);
  for (let one = 0; one < count; one++) if (crowds(one)) recall(one, time);
  for (const vehicles of [true, false]) {
    // Birds are over everybody, and what lies flat is under them.
    const all = front.filter(
      (one) =>
        solid[one] === vehicles &&
        !(flagsOf(one) & CellBit.bird) &&
        !lowest[one] &&
        limbOf[one]! < 0,
    );
    taken.fill(0);
    const crowd = all.filter(crowds);
    // Whoever was there keeps their place, whoever comes up to them.
    for (const ones of [crowd.filter(stayed), crowd.filter((one) => !stayed(one))])
      for (const one of ones) {
        const flags = flagsOf(one);
        const { cols, rows } = drawn[one]!;
        const [col, row] = placeOf(one);
        const who = [drawn[one]!, col, row, slots] as const;
        const [c, r] = [col + (cols >> 1), row + (rows >> 1)];
        const under = !vehicles && c >= 0 && r >= 0 && c < wide && r < tall && bodies[r * wide + c];
        // A vehicle beside another one is told from it without a margin (glide.ts `hide`), and so
        // are those who stand together for a while.
        const beside = vehicles && !stands[one] && flags & CellBit.vehicle;
        const alone = beside || yields[one] || apart.has(one) || isParkedCar(flags) ? OWN : MARGIN;
        // Of those who stand up, how much others have is only known then (stand/up.ts `hideStanding`).
        if (standing && !under) continue;
        const lost = under ? 0 : covered(...who, alone);
        const fit = fits(one, lost, !!under, time);
        const light = lightOf(one, fit, time);
        if (!light) gone.add(one);
        else if (light < 1) list[one * STRIDE + 2] = dim(list[one * STRIDE + 2]!, light);
        if (fit) covered(...who);
        else leaves.add(one);
      }
    for (const one of all) {
      if (leaves.has(one)) continue;
      if (vehicles) {
        if (!lights[one]) each(one, (place) => (bodies[place] ||= one + 1));
      } else each(one, (place) => bodies[place] && over.add(bodies[place] - 1));
    }
  }
  // Their hands and feet come and go with them.
  for (let one = 0; one < count; one++) {
    const whose = limbOf[one]!;
    if (whose < 0) continue;
    if (gone.has(whose)) gone.add(one);
    else list[one * STRIDE + 2]! += list[whose * STRIDE + 2]! % 1;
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
