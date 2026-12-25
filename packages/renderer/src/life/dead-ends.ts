import { inTile } from './geometry';
import { DEFAULT_ROAD_WIDTH_M } from './config';
import { VEHICLES, type CraftType } from './vehicles';
import type { Mover, TileLife } from './simulate';

/** Where a street that leaves its tile goes on in the next one, if that is there. */
export type StreetBeyond = (code: number) => { life: TileLife; code: number } | undefined;

/**
 * Streets that a vehicle doesn't get out of. Whoever goes into a dead end has to turn round in it, so a
 * vehicle that is longer than the street is wide stays out, and so does one that a wall would keep
 * from coming round: it would stand at the end, with a queue behind it. A street whose corners are
 * all too tight for a vehicle is as bad.
 */
export class DeadEnds {
  private readonly ways = new Map<string, boolean>();
  private beyond?: StreetBeyond;
  constructor(private readonly life: TileLife) {}

  /** Other tiles have come or gone. */
  connect(beyond: StreetBeyond): void {
    this.beyond = beyond;
    this.ways.clear();
  }
  /** The walls have changed. */
  reground(): void {
    this.ways.clear();
  }

  /** Whether `vehicle` could not get out again of the street that `code` leads into. */
  traps(vehicle: Mover['vehicle'], code: number): boolean {
    return !!vehicle && !this.leadsOut(vehicle, code);
  }

  /** Whether one gets out: to where the loaded tiles end, round in a circle, or back the way it came. */
  private leadsOut(vehicle: CraftType, code: number): boolean {
    const key = `${vehicle}/${code}`,
      known = this.ways.get(key);
    if (known !== undefined) return known;
    // Whoever comes by here again goes round in a circle.
    this.ways.set(key, true);
    const { life } = this,
      { starts, coords, widths } = life.geo,
      line = code >> 1,
      dir = code & 1 ? -1 : 1,
      end = dir === 1 ? starts[line + 1]! - 1 : starts[line]!,
      exits = life.exitOptions({ kind: 'vehicle', line, dir }, end);
    let out = exits.some(
      (exit) => life.getsRound(vehicle, code, exit) && this.leadsOut(vehicle, exit),
    );
    if (!exits.length) {
      if (inTile({ x: coords[end * 2]!, y: coords[end * 2 + 1]! }))
        out =
          VEHICLES[vehicle].length <= (widths[line] || DEFAULT_ROAD_WIDTH_M) &&
          life.turnsRound(vehicle, code);
      else {
        const on = this.beyond?.(code);
        out = !on || on.life.deadEnds.leadsOut(vehicle, on.code);
      }
    }
    this.ways.set(key, out);
    return out;
  }
}
