/**
 * What the people and animals of the rice fields go by in a frame (fields/index.ts). It is the wild
 * animals' scene (wildlife/scene.ts) with the farms in view, whose work the ground is drawn from too.
 */
import type { HarvestConfig } from '@atlas/shared';
import type { LngLat, Troop, Wild, WildScene } from '../wildlife/scene';
import type { WindNow } from '../life/wind';
import type { Cover } from './cover';
import type { FireLine } from './burning';
import type { Trip } from './commute';
import type { Farm, Job, Look } from './farms';
import { meet, type FarmShape, type Ground, type Spot } from './land';
import type { VisibleAgent } from '../life/simulate';
import type { SoundingPlace } from '../surroundings';

export type FieldScene = WildScene & {
  /** The farms in view and right round it, nearest to its middle first. */
  farms: readonly Farm[];
  ground: Ground;
  cover: Cover;
  /** The cursor on the ground, m. */
  pointer?: Spot | undefined;
  wind: WindNow;
  /** How hard a gust blows at a place (life/gusts.ts `gustOverMap`). */
  gust: (lng: number, lat: number) => number;
  harvest?: HarvestConfig | undefined;
  /** Whether a farm's people are out: by day, and not in a storm; and on their way there and home. */
  out: (farm: Farm) => boolean;
  /** Where those of a farm are who are on their way (`Crew.commutes`). */
  trip: (farm: Farm) => Trip | undefined;
  /** A click has something else begin there: those who are still about only walk home. */
  left?: ((farm: Farm) => boolean) | undefined;
  /** The clock its work goes by, s (farms.ts `workClock`): what `shiftOf` and `plotLook` want. */
  worked: (farm: Farm) => number;
  /** What covers the ground there, if it is a plot (farms.ts). */
  covers: (at: LngLat) => Look | undefined;
  /** Whether the pack has whirls of dust (`climate.crops.whirls`). */
  whirls: boolean;
  /** The lines of fire in the straw, the nearest to the middle of the view first, and whether it is their time of day. */
  lines: readonly FireLine[];
  night: boolean;
  /** A storm: nobody stays out. */
  storm: boolean;
  /**
   * Whether the map leans (tilt.ts), so that crops stand up (stand/): then there is more to see. And of
   * the farms in view that nobody has anything to do at, those where they stand so high that they hide
   * somebody; none on a flat map.
   */
  leans?: boolean | undefined;
  standing?: readonly Farm[];
};

export type Harvest = Wild & {
  /** What of theirs is heard for as long as it is there. */
  places?: readonly SoundingPlace[];
};
export type Crew = Omit<Troop, 'update'> & {
  update(scene: FieldScene): Harvest;
  /** They walk to their farm and home again: `FieldScene.trip` says where they are meanwhile. */
  commutes?: true;
  /** Whether something of theirs lies there, which answers a click by itself. */
  minds?(at: LngLat): boolean;
};

/** Who is clicked waves for so long, s; and how close to them a click is that they see, m. */
export const HAIL = { seconds: 2.6, near: 1.2, characters: 1.5 } as const;
export const hailReach = (wide: number) => Math.max(HAIL.near, HAIL.characters * wide);

/** Those of the farms that have this to do. */
export const farmsWith = ({ farms }: FieldScene, ...jobs: Job[]): Farm[] =>
  farms.filter(({ job }) => job !== undefined && jobs.includes(job));

/** So far out of the view, m, they come and go. */
const ASIDE = 20;
/**
 * Which of them have something where there may only be so much of it at a time. Whoever has it keeps
 * it, and a farm that was passed over while in view has to wait until it is out of it: nothing comes
 * out of thin air.
 */
export class Cast {
  /** Those in view, and which of them have it. */
  private seen = new Map<number, boolean>();
  pick({ bounds, ground }: FieldScene, farms: readonly Farm[], most: number): Farm[] {
    const [x0, y0, x1, y1] = ground.boxOf(bounds);
    const view = [x0 - ASIDE, y0 - ASIDE, x1 + ASIDE, y1 + ASIDE] as const;
    const here = farms.filter(({ box }) => meet(view, box));
    const last = this.seen;
    let room = most - here.filter(({ key }) => last.get(key)).length;
    this.seen = new Map(here.map(({ key }) => [key, last.get(key) ?? room-- > 0]));
    return here.filter(({ key }) => this.seen.get(key));
  }
  clear() {
    this.seen.clear();
  }
}

/**
 * Where somebody in a farm is, in its own coordinates, and which way they face there, for an agent:
 * a farm may bend, so both are worked out on the map.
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
