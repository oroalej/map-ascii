/**
 * Where a herd of carabaos swims over a river (wildlife/herd-crossing.ts), and where each of them is on
 * that way: from the grass down to the water's edge, over with the current taking them down the river, up
 * the other bank, and there slowly back up along it, grazing, to where they go in again.
 */
import { sample } from '../life/exhaust';
import { BankKind } from '../life/river-look';
import { between } from '../touch/ink';
import { flowBy, from, SPOTS, type Spot } from './fishing-spots';
import type { Rivers } from './river';
import type { LngLat } from './scene';
import type { Shore } from './shore';
import type { BankLand } from './wallow-ground';

export const HERD_WAY = {
  /** How wide the river is, m. */
  wide: [16, 60],
  /** How far from the water they graze, m, and how far apart along the bank that is tried. */
  graze: 5.5,
  along: [-9, 0, 9, 18],
  /** How far from the place itself it may be, m down the river, the first of these that will do. */
  tries: [0, 12, -12, 24, -24, 36, -36],
  /** How much room there is round that, m: they go under the trees; and how far from a bridge it is. */
  room: { built: 3.2, field: 0, trees: 0 },
  bridge: 26,
  /** m/s: on land, as they swim, and as they graze their way back; and how far they lie behind each other, m. */
  walks: 0.75,
  swims: 0.7,
  grazes: 0.16,
  gap: 3.6,
  /** How far the current takes one at most on its way over, m. */
  most: 17,
} as const;

/** A way over: from the water's middle in meters down the river, and to its right. */
export type Crossing = {
  spot: Spot;
  at: LngLat;
  /** A step of one meter down the river, and to its right side, east and north. */
  down: readonly [number, number];
  right: readonly [number, number];
  /** How far the water's edge is on the left, less than 0, and on the right, m. */
  edges: readonly [number, number];
};

/** What they can't climb. */
const STEEP = new Set<number | undefined>([BankKind.cut, BankKind.stone]);
/**
 * Where a herd can go over by a place: flat banks and open ground by the water on both sides, for as far
 * as they need; a little up or down the river if not right there.
 */
export function crossingAt(
  spot: Spot,
  rivers: Rivers,
  shore: Shore,
  landAt: (at: LngLat) => BankLand | undefined,
): Crossing | undefined {
  const flow = flowBy(rivers, spot.at, 1, SPOTS.bank);
  if (!flow) return undefined;
  const [east, north] = flow.along;
  for (const off of HERD_WAY.tries) {
    const crossing = wayOver(spot, from(spot.at, east! * off, north! * off), rivers, shore, landAt);
    if (crossing) return crossing === 'unknown' ? undefined : crossing;
  }
  return undefined;
}
function wayOver(
  spot: Spot,
  middle: LngLat,
  rivers: Rivers,
  shore: Shore,
  landAt: (at: LngLat) => BankLand | undefined,
): Crossing | 'unknown' | undefined {
  // Whether it is any good may show with the next tile, and it is not to be another one then.
  if (!shore.knows(middle)) return 'unknown';
  const flow = flowBy(rivers, middle, 1, SPOTS.bank);
  const edges = flow && shore.reach(middle, flow.out, SPOTS.bank);
  if (!edges) return undefined;
  const wide = edges[1] - edges[0];
  if (wide < HERD_WAY.wide[0] || wide > HERD_WAY.wide[1]) return undefined;
  if (shore.bridged(middle, HERD_WAY.bridge)) return undefined;
  const crossing: Crossing = {
    ...{ spot, at: middle, edges },
    down: [flow.along[0]!, flow.along[1]!],
    right: [flow.out[0]!, flow.out[1]!],
  };
  for (const [i, edge] of edges.entries())
    for (const along of HERD_WAY.along)
      for (const far of [1.5, HERD_WAY.graze]) {
        const at = placeOf(crossing, along, edge + (i ? far : -far));
        const land = shore.knows(at) && landAt(at);
        if (!land) return 'unknown';
        if (shore.wet(at) || !land.open(at, HERD_WAY.room)) return undefined;
        // Where they go in and, with a weak current, come out.
        if (!along && STEEP.has(shore.bankAt(at))) return undefined;
      }
  // And water all the way between.
  for (const along of HERD_WAY.along)
    if (!shore.wet(placeOf(crossing, along, (edges[0] + edges[1]) / 2))) return undefined;
  return crossing;
}
export const placeOf = ({ at, down, right }: Crossing, along: number, aside: number): LngLat =>
  from(at, down[0] * along + right[0] * aside, down[1] * along + right[1] * aside);

/** One way over that is under way: from which side, since when, and how far down the river it ends, m. */
export type Leg = { side: 1 | -1; since: number; drift: number };

/** What one of them is at, `gone` s after it set out: how far down the river, to its right, and in what. */
export type Step = {
  along: number;
  aside: number;
  does: 'waits' | 'walks' | 'swims' | 'climbs' | 'grazes';
  /** Which way it heads there: down the river, and to its right. */
  way: readonly [number, number];
  /** How far into that it is, 0-1, and how long it has been out of the water, s. */
  into: number;
  dry: number;
};
/** How long the ways take: to the water, over it, up the bank, and back along it, s. */
export function timesOf({ edges }: Crossing, { drift }: Leg) {
  const { graze, walks, swims, grazes } = HERD_WAY;
  const wide = edges[1] - edges[0];
  return {
    walk: (graze + 1) / walks,
    swim: (wide - 2) / swims,
    climb: (graze + 1) / walks,
    back: Math.abs(drift) / grazes,
  };
}
export function stepOf(crossing: Crossing, leg: Leg, gone: number): Step {
  const { edges } = crossing;
  const { side, drift } = leg;
  const { graze } = HERD_WAY;
  const times = timesOf(crossing, leg);
  // From the left bank they go to the right, and back.
  const [starts, ends] = side > 0 ? edges : [edges[1], edges[0]];
  const [first, last] = [starts - side * graze, ends + side * graze];
  const [into, out] = [starts + side, ends - side];
  if (gone <= 0)
    return { along: 0, aside: first, does: 'waits', way: [0, side], into: 0, dry: Infinity };
  if (gone < times.walk) {
    const t = gone / times.walk;
    return { along: 0, aside: first + (into - first) * t, does: 'walks', way: [0, side], into: t, dry: Infinity }; // prettier-ignore
  }
  gone -= times.walk;
  if (gone < times.swim) {
    const t = gone / times.swim;
    // Strongest in the middle; and they keep their heads a little up the river against it.
    const taken = t * t * (3 - 2 * t);
    const lean = Math.atan2(-0.35 * drift, Math.abs(out - into)) * 4 * t * (1 - t);
    return {
      ...{ along: drift * taken, aside: into + (out - into) * t, does: 'swims', into: t, dry: 0 },
      way: [Math.sin(lean), side * Math.cos(lean)],
    };
  }
  gone -= times.swim;
  if (gone < times.climb) {
    const t = gone / times.climb;
    return { along: drift, aside: out + (last - out) * t, does: 'climbs', way: [0, side], into: t, dry: gone }; // prettier-ignore
  }
  gone -= times.climb;
  const t = times.back ? Math.min(1, gone / times.back) : 1;
  const heads = drift > 0 ? -1 : 1;
  return {
    ...{ along: drift * (1 - t), aside: last, does: t < 1 ? 'grazes' : 'waits' },
    way: t < 1 ? [heads, 0] : [0, -side],
    ...{ into: t, dry: gone + times.climb },
  };
}

/** The animals of a herd: which is first, how far beside the way each goes, m, and how late it is, s. */
export type Beast = {
  seed: number;
  late: number;
  beside: number;
  /** Where it stands on the grass, m down the river from the middle of the herd. */
  stands: number;
};
export function beastsOf(seed: number, count: number): Beast[] {
  let late = 0;
  return Array.from({ length: count }, (_, i) => {
    const dice = (tag: number) => sample(seed, 10 * i + tag, 881);
    if (i) late += (HERD_WAY.gap / HERD_WAY.swims) * between([0.9, 1.25], dice(1));
    // Beside each other, with room for each.
    const stands = (((i * 2) % count) - (count - 1) / 2) * 3.5 + between([-0.5, 0.5], dice(3));
    return {
      ...{ seed: (seed + 7919 * (i + 1)) >>> 0, late },
      ...{ beside: between([-0.7, 0.7], dice(2)), stands },
    };
  });
}
