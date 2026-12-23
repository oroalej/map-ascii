/**
 * What the people and animals of the rice fields go by in a frame (fields/index.ts). It is the wild
 * animals' scene (wildlife/scene.ts) with the farms in view, whose work the ground is drawn from too.
 */
import type { HarvestConfig } from '@atlas/shared';
import type { Troop, Wild, WildScene } from '../wildlife/scene';
import type { WindNow } from '../life/wind';
import type { Cover } from './cover';
import type { Farm, Job } from './farms';
import type { Ground, Spot } from './land';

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
  /** A storm: nobody stays out. */
  storm: boolean;
};

export type Harvest = Wild & {
  /** Smoke (life/exhaust.ts `PUFF_STRIDE`). */
  puffs?: readonly number[];
};
export type Crew = Omit<Troop, 'update'> & { update(scene: FieldScene): Harvest };

/** Those of the farms that have this to do. */
export const farmsWith = ({ farms }: FieldScene, ...jobs: Job[]): Farm[] =>
  farms.filter(({ job }) => job !== undefined && jobs.includes(job));
