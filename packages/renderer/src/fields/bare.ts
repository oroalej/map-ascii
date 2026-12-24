/**
 * Which farms lie bare, with nobody at work there, for the children with their kites
 * (life/kite-ground.ts). They are in the simulation, where nothing else is known of the fields; what
 * a farm grows is the same sum there as here.
 */
import type { BBox, ClimateConfig, LngLat } from '@atlas/shared';
import { skyAnchor } from '../life/sky';
import { growthOf, jobOf, liesOn, Look, type Calendar } from './farms';
import { farmShape, Ground, LAND, ofFarm } from './land';

/** The city's date: which of its farms grow what goes by it. */
export type CropDay = Omit<Calendar, 'crops'>;
/** Where a crop stands that people keep out of: another `key` says that it may be elsewhere. */
export type Standing = { key: string; at: (place: LngLat) => boolean };

/** What nobody minds being trodden on: weeds, stubble, and the leaves of cut cane. */
const BARE: ReadonlySet<Look> = new Set([Look.dry, Look.stubble, Look.trash]);

export class BareLand {
  private ground: Ground;
  private standing: Standing = { key: '', at: () => true };

  constructor(
    private crops: NonNullable<ClimateConfig['crops']>,
    bounds: BBox,
  ) {
    this.ground = new Ground(skyAnchor(bounds));
  }

  /** Where there is a crop on a day, or somebody at work. */
  on({ year, dayOfYear }: CropDay): Standing {
    const key = `${year}/${dayOfYear}`;
    if (this.standing.key === key) return this.standing;
    const { ground, crops } = this;
    const lies = liesOn(ground);
    const calendar = { crops, year, dayOfYear };
    const farms = (i: number, j: number) =>
      ([0, 1] as const).map((half) => {
        const shape = farmShape([i, j], half);
        const { look, chores, progress } = growthOf(shape, calendar, lies);
        return { shape, stands: !BARE.has(look) || !!jobOf(shape, chores, progress) };
      });
    const blocks = new Map<string, ReturnType<typeof farms>>();
    const at = (place: LngLat) => {
      const land = ground.land(place);
      const [i, j] = land.map((v) => Math.floor(v / LAND.block)) as [number, number];
      const name = `${i}/${j}`;
      let two = blocks.get(name);
      if (!two) blocks.set(name, (two = farms(i, j)));
      return two[ofFarm(two[0]!.shape, land)[1] < LAND.deep ? 0 : 1]!.stands;
    };
    return (this.standing = { key, at });
  }
}
