/** Traffic lights as the power knows them: by their junctions, whose heads all hang on one controller (power.ts). */
import { localMetricProjection } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { signalIdentity } from '../life/signals';
import type { LampFixture } from './lamps';

type LngLat = readonly [number, number];
type Head = Extract<StreetFixture, { kind: 'signal' }>;
/** What a brownout begins at: a streetlight or a traffic light, and the middle of the street it stands beside. */
export type Mains = Pick<LampFixture, 'base' | 'roadCenter'>;
export type Junction = {
  /** The controller's `signalIdentity`. */
  key: string;
  seed: number;
  midBlock: boolean;
  /** Where its lights stand, and the ground in the middle of them. */
  heads: readonly LngLat[];
  middle: LngLat;
};

export const metersFrom = (from: LngLat) => {
  const { to } = localMetricProjection(from);
  return (at: LngLat) => Math.hypot(...to(at));
};
/** The one nearest to a place. */
export function nearestTo<T>(from: LngLat, those: readonly T[], where: (one: T) => LngLat) {
  const away = metersFrom(from);
  let least = Infinity,
    nearest: T | undefined;
  for (const one of those) {
    const meters = away(where(one));
    if (meters < least) [least, nearest] = [meters, one];
  }
  return nearest;
}

/** The junctions with lights among all that stands there. */
export function junctionsOf(fixtures: readonly StreetFixture[]): Junction[] {
  const found = new Map<string, Head[]>();
  for (const fixture of fixtures) {
    if (fixture.kind !== 'signal') continue;
    const key = signalIdentity(fixture.seed, fixture.midBlock);
    const heads = found.get(key);
    if (heads) heads.push(fixture);
    else found.set(key, [fixture]);
  }
  return [...found].map(([key, heads]) => {
    const mean = (axis: 0 | 1) =>
      heads.reduce((sum, { base }) => sum + base[axis], 0) / heads.length;
    const { seed, midBlock } = heads[0]!;
    return {
      key,
      seed,
      midBlock,
      heads: heads.map(({ base }) => base),
      middle: [mean(0), mean(1)],
    };
  });
}

/** The power of a junction, taken by the light there that is nearest to a place: that corner's block goes dark. */
export const mainsAt = ({ heads, middle }: Junction, by: LngLat): Mains => {
  const [lng, lat] = nearestTo(by, heads, (head) => head)!;
  return { base: [lng, lat], roadCenter: [middle[0], middle[1]] };
};
