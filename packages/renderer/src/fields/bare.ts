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

/** What nobody minds being trodden on: weeds, stubble, and the leaves of cut cane. */
const BARE: ReadonlySet<Look> = new Set([Look.dry, Look.stubble, Look.trash]);

export class BareLand {
  private ground: Ground;
  private standing: Standing = { key: '', at: () => true };

  constructor(
    private crops: NonNullable<ClimateConfig['crops']>,
    bounds: BBox,
    lay?: LayFile,
  ) {
    this.ground = new Ground(skyAnchor(bounds), lay && decodeLay(lay), crops.strips);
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
        const { look, mixed, row, chores, progress } = growthOf(shape, calendar, lies);
        const busy = !!jobOf(shape, chores, progress);
        // Of two long strips each has a crop, and people, of its own.
        const stands = ([0, 1] as const).map((of) =>
          shape.strips === 'two'
            ? !BARE.has(mixed![3 * of]!) || (busy && row === of)
            : !BARE.has(look) || busy,
        );
        return { shape, stands };
      });
    const blocks = new Map<string, ReturnType<typeof farms>>();
    const at = (place: LngLat) => {
      const block = ground.blockAt(place);
      // Where the lay knows of no farm the map has plain rows, and something always stands there.
      if (!block) return true;
      const name = block.join('/');
      let two = blocks.get(name);
      if (!two) blocks.set(name, (two = farms(block)));
      const down = ofFarm(two[0]!.shape, ground.meters(place))[1];
      const half = down < LAND.deep ? 0 : 1;
      const { shape, stands } = two[half]!;
      return stands[down - half * LAND.deep < shape.border ? 0 : 1]!;
    };
    return (this.standing = { key, at });
  }
}
