/**
 * Dust from the dirt roads (SPEC.md §4 "Dusty trees"): in the dry months it lies on the trees and the
 * weeds beside them until they are a dull brown, and the first rain washes it off. Which roads are
 * dirt is up to the city's pack (`streets.unpaved`). The drawings read it with `dustGlsl`
 * (shaders/drawings/dust.ts).
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import type { Cloudburst } from './cloudburst';
import type { YearNow } from './year';

export const DUST = {
  /** From this share of dry grass on the roads are as dusty as they get. */
  dry: 0.3,
  /**
   * How long full rain takes to wash it all off, and how long until all of it is back, s; and from
   * how hard rain on it runs off at all: a drizzle only keeps more from settling.
   */
  washes: 45,
  runs: 0.35,
  settles: 720,
  /** How far from the edge of a dirt road a tree is as dusty as can be, and from where on not at all, m. */
  reach: [4, 16],
  /** How long a visitor's little cloud takes, s, which rains on them from just above. */
  bursts: 9,
  /**
   * The most places such clouds have washed that are known at a time. With more than it `keeps`, the
   * oldest are dusty again within so many s.
   */
  washed: 6,
  keeps: 4,
  fades: 4,
} as const;

/** The dust in the air, in the light: tan, as the road it comes off and what lies on the trees. */
export const DUST_INKS = [0xdcc29a, 0xc9ab7e, 0xe6d2b0] as const;

/** How dusty the season makes whatever stands right beside a dirt road, 0-1. */
export const dustSeason = ({ dry }: YearNow) => Math.min(1, dry / DUST.dry);

/**
 * How much dust there is, 0-1 of what the season has, `dt` seconds later where it rains as hard as
 * `rain`. Without a `was` the map opens as it would be by then: dusty, or washed by the rain.
 */
export function stepDust(was: number | undefined, rain: number, dt: number): number {
  if (was === undefined) return rain >= DUST.runs ? 0 : 1;
  if (rain >= DUST.runs) return Math.max(0, was - (rain * dt) / DUST.washes);
  return rain > 0.1 ? was : Math.min(1, was + dt / DUST.settles);
}

/** How dusty a tree is, 0-1, so many m from the edge of the nearest dirt road. */
export const dustAt = (meters: number) =>
  1 - Math.min(1, Math.max(0, (meters - DUST.reach[0]) / (DUST.reach[1] - DUST.reach[0])));

/** Where a visitor's little cloud has rained: how clean it has washed what stands there, 0-1. */
export type Washed = Pick<Cloudburst, 'id' | 'at' | 'radiusM' | 'wet'> & { clean: number };

const NONE: readonly Washed[] = [];
/**
 * The places those clouds have washed, `dt` seconds later: the dust there is back as late as after
 * any other rain, long after the ground has dried. The same list while there are none.
 */
export function stepWashed(
  was: readonly Washed[],
  bursts: readonly Cloudburst[],
  dt: number,
): readonly Washed[] {
  if (!was.length && !bursts.length) return NONE;
  const now = new Map(was.map((place) => [place.id, { ...place, wet: 0 }]));
  for (const { id, at, radiusM, rain, wet } of bursts) {
    // Ground that is only still wet from one is no place of its own.
    if (!rain && !now.has(id)) continue;
    const clean = Math.min(1, (now.get(id)?.clean ?? 0) + (rain * dt) / DUST.bursts);
    now.set(id, { id, at, radiusM, wet: Math.max(rain, wet), clean });
  }
  const over = now.size - DUST.keeps;
  return [...now.values()]
    .map((place, i) => {
      if (place.wet > 0 && i >= over) return place;
      return { ...place, clean: place.clean - dt / (i < over ? DUST.fades : DUST.settles) };
    })
    .filter(({ clean, wet }) => clean > 0 || wet > 0)
    .slice(-DUST.washed);
}

/** How soon a round is as clean as it gets from its rim in, as the cloud rains (cloudburst.ts). */
export const RIM = 2.5;
/** How much of the dust such clouds have left at a place, 0-1. */
export const dustLeft = (washed: readonly Washed[], [lng, lat]: Washed['at']): number =>
  washed.reduce((left, { at, radiusM, clean }) => {
    const [east, north] = [lng - at[0], lat - at[1]];
    const across = east * Math.cos((lat * Math.PI) / 180);
    const far = ((across * across + north * north) * METERS_PER_DEGREE ** 2) / radiusM ** 2;
    return left * (1 - Math.min(1, Math.max(0, (1 - far) * RIM)) * clean);
  }, 1);
