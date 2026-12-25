/**
 * Which farms lie bare, with nobody at work there, for the children with their kites
 * (life/kite-ground.ts). They are in the simulation, where nothing else is known of the fields; what
 * a farm grows is the same sum there as here.
 */
import { decodeLay, type BBox, type ClimateConfig, type LayFile, type LngLat } from '@atlas/shared';
import { skyAnchor } from '../life/sky';
import { growthOf, jobOf, liesOn, Look, type Calendar } from './farms';
import { farmShape, Ground, LAND, ofFarm } from './land';
import type { Block } from './lay';

/** The city's date: which of its farms grow what goes by it. */
export type CropDay = Omit<Calendar, 'crops'>;
/** Where a crop stands that people keep out of: another `key` says that it may be elsewhere. */
export type Standing = { key: string; at: (place: LngLat) => boolean };

/** What nobody minds being trodden on: weeds, grass, stubble, and the leaves of cut cane. */
const BARE: ReadonlySet<Look> = new Set([Look.dry, Look.stubble, Look.trash, Look.pasture]);

export class BareLand {
  private ground: Ground;
  private standing: Standing = { key: '', at: () => true };

  constructor(
    private crops: NonNullable<ClimateConfig['crops']>,
    bounds: BBox,
    lay?: LayFile,
  ) {
    this.ground = new Ground(skyAnchor(bounds), lay && decodeLay(lay));
  }

  /** Where there is a crop on a day, or somebody at work. */
  on({ year, dayOfYear }: CropDay): Standing {
    const key = `${year}/${dayOfYear}`;
    if (this.standing.key === key) return this.standing;
    const { ground, crops } = this;
    const lies = liesOn(ground);
    const calendar = { crops, year, dayOfYear };
    const farms = (block: Block) =>
      ([0, 1] as const).map((half) => {
        const shape = farmShape(ground.lay, block, half);
        const { look, chores, progress } = growthOf(shape, calendar, lies);
        return { shape, stands: !BARE.has(look) || !!jobOf(shape, chores, progress) };
      });
    const blocks = new Map<string, ReturnType<typeof farms>>();
    const at = (place: LngLat) => {
      const block = ground.blockAt(place);
      // Where the lay knows of no farm the map has plain rows, and something always stands there.
      if (!block) return true;
      const name = block.join('/');
      let two = blocks.get(name);
      if (!two) blocks.set(name, (two = farms(block)));
      return two[ofFarm(two[0]!.shape, ground.meters(place))[1] < LAND.deep ? 0 : 1]!.stands;
    };
    return (this.standing = { key, at });
  }
}
