import { inTile } from './geometry';
import { DEFAULT_ROAD_WIDTH_M, WAY_ROUND } from './config';
import { VEHICLES, type CraftType } from './vehicles';
import type { TileLife } from './tile/tile-life';
import { getsRound, turnsRound } from './tile/way-round';

/** Where a street that leaves its tile goes on in the next one, if that is there. */
export type StreetBeyond = (code: number) => { life: TileLife; code: number } | undefined;

/**
 * Streets that a vehicle doesn't get out of. Whoever goes into a dead end has to turn round in it, so a
 * vehicle that is longer than the street is wide stays out: it would stand at its end, with a queue
 * behind it. So does one that a wall would keep from turning there, or from getting round any corner
 * of the street.
 */
export class DeadEnds {
  private readonly rooms = new Map<number, number>();
  private readonly shut = new Map<string, boolean>();
  /** The other tiles whose answers go by what stands in this one. */
  private readonly asked = new Set<DeadEnds>();
  private beyond?: StreetBeyond;
  constructor(private readonly life: TileLife) {}

  /** Other tiles have come or gone. */
  connect(beyond: StreetBeyond): void {
    this.beyond = beyond;
    this.rooms.clear();
    this.shut.clear();
    this.asked.clear();
  }
  /** What stands by the streets has changed. */
  reground(): void {
    this.shut.clear();
    for (const other of this.asked) other.shut.clear();
    this.asked.clear();
  }

  /** Whether `vehicle` is too long to turn round where the street that `code` leads into ends. */
  traps(vehicle: CraftType, code: number): boolean {
    return VEHICLES[vehicle].length > this.room(code);
  }

  /** Whether walls would keep it from ever getting out of there again. */
  walledIn(vehicle: CraftType, code: number): boolean {
    const key = `${vehicle}/${code}`;
    let shut = this.shut.get(key);
    if (shut === undefined)
      this.shut.set(key, (shut = this.shutIn(vehicle, code, WAY_ROUND.streets, this)));
    return shut;
  }

  private endOf(code: number) {
    const { starts, coords } = this.life.geo,
      line = code >> 1,
      dir = code & 1 ? -1 : 1,
      end = dir === 1 ? starts[line + 1]! - 1 : starts[line]!;
    return {
      exits: this.life.exitOptions({ kind: 'vehicle', line, dir }, end),
      /** Whether it ends in this tile, rather than run on in the next. */
      here: inTile({ x: coords[end * 2]!, y: coords[end * 2 + 1]! }),
    };
  }

  /** The same, as far as one can tell within so many streets and tiles, for the tile that asks. */
  private shutIn(
    vehicle: CraftType,
    code: number,
    streets: number,
    asks: DeadEnds,
    tiles: number = WAY_ROUND.tiles,
  ): boolean {
    const { life } = this,
      { exits, here } = this.endOf(code);
    if (exits.length)
      return exits.every(
        (exit) =>
          !getsRound(life, vehicle, code, exit) ||
          (streets > 1 && this.shutIn(vehicle, exit, streets - 1, asks, tiles)),
      );
    if (here) return !turnsRound(life, vehicle, code);
    // A street without corners may run round in a circle through several tiles.
    const on = tiles > 1 ? this.beyond?.(code) : undefined;
    if (!on) return false;
    on.life.deadEnds.asked.add(asks);
    return on.life.deadEnds.shutIn(vehicle, on.code, streets, asks, tiles - 1);
  }

  /**
   * How wide the street is where one has to turn round, m, with no limit where one never has to: where
   * it leaves the loaded tiles, or where one can drive in a circle.
   */
  private room(code: number): number {
    const known = this.rooms.get(code);
    if (known !== undefined) return known;
    // Whoever comes by here again goes round in a circle.
    this.rooms.set(code, Infinity);
    const { exits, here } = this.endOf(code);
    let room = 0;
    for (const exit of exits) if ((room = Math.max(room, this.room(exit))) === Infinity) break;
    if (!exits.length) {
      const on = here ? undefined : this.beyond?.(code);
      if (here) room = this.life.geo.widths[code >> 1] || DEFAULT_ROAD_WIDTH_M;
      else room = on ? on.life.deadEnds.room(on.code) : Infinity;
    }
    this.rooms.set(code, room);
    return room;
  }
}
