/**
 * What the people and animals of the rice fields go by in a frame (fields/index.ts). It is the wild
 * animals' scene (wildlife/scene.ts) with the farms in view, whose work the ground is drawn from too.
 */
import type { HarvestConfig } from '@atlas/shared';
import type { LngLat, Troop, Wild, WildScene } from '../wildlife/scene';
import type { WindNow } from '../life/wind';
import type { Cover } from './cover';
import type { Farm, Job } from './farms';
import type { FarmShape, Ground, Spot } from './land';
import type { VisibleAgent } from '../life/simulate';

export type FieldScene = WildScene & {
  /** The farms in view and right round it, nearest to its middle first. */
  farms: readonly Farm[];
  ground: Ground;
  cover: Cover;
  /** The cursor on the land (land.ts), m. */
  pointer?: Spot | undefined;
  wind: WindNow;
  /** How hard a gust blows at a place (life/gusts.ts `gustOverMap`). */
  gust: (lng: number, lat: number) => number;
  harvest?: HarvestConfig | undefined;
  /** Whether a farm's people are out: by day, and not in a storm. */
  out: (farm: Farm) => boolean;
  /** The clock its work goes by, s (farms.ts `workClock`): what `shiftOf` and `plotLook` want. */
  worked: (farm: Farm) => number;
  /** A storm: nobody stays out. */
  storm: boolean;
};

export type Harvest = Wild & {
  /** Smoke (life/exhaust.ts `PUFF_STRIDE`). */
  puffs?: readonly number[];
};
export type Crew = Omit<Troop, 'update'> & {
  update(scene: FieldScene): Harvest;
  /** Whether something of theirs lies there, which answers a click by itself. */
  minds?(at: LngLat): boolean;
};

/** Those of the farms that have this to do. */
export const farmsWith = ({ farms }: FieldScene, ...jobs: Job[]): Farm[] =>
  farms.filter(({ job }) => job !== undefined && jobs.includes(job));

/**
 * Where somebody in a farm is, in its own coordinates, and which way they face there, for an agent:
 * the ground sways, so both are worked out on the map.
 */
export function stand(
  ground: Ground,
  farm: FarmShape,
  [along, across]: Spot,
  [u, v]: Spot,
): Pick<VisibleAgent, 'lng' | 'lat' | 'ahead'> {
  const [lng, lat] = ground.mapIn(farm, [along, across]);
  const far = Math.hypot(u, v) || 1;
  return { lng, lat, ahead: ground.mapIn(farm, [along + u / far, across + v / far]) };
}
