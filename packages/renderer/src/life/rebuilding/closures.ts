/**
 * Streets whose outer lanes are closed for a stretch (plan.ts): to the traffic each is only as wide as
 * what is left of it, from one junction to the next, so that whoever comes in keeps to the middle and
 * nobody stops at a curb there.
 */
import { localMetricProjection } from '@atlas/shared';
import { Way } from '../../fields/way';
import { tileToLngLat } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import type { LifeGeometry } from '../geometry';
import { hashString } from '../random';

export type Closure = {
  /** The street's id in the map, and the line it follows. */
  id: string;
  line: readonly (readonly [number, number])[];
  /** From where to where along that, m, and how wide it is for driving there, m. */
  from: number;
  to: number;
  wide: number;
};

/**
 * How wide each street was that has been made narrower, for as long as its tile's geometry is kept
 * anywhere: that may be long after the world let the tile go, and after another block was closed.
 */
const before = new WeakMap<LifeGeometry, Map<number, number>>();

export class Closures {
  private readonly all: readonly (Closure & {
    hash: number;
    along: (at: readonly [number, number]) => number;
  })[];

  constructor(closures: readonly Closure[]) {
    this.all = closures.map((one) => {
      const plane = localMetricProjection(one.line[0]!);
      const way = new Way(one.line.map((at) => plane.to(at)));
      return { ...one, hash: hashString(one.id), along: (at) => way.along(plane.to(at)) };
    });
  }

  /** The lines of a tile that they are on, and how wide those are then. */
  private *of(tile: TileId, geo: LifeGeometry): Generator<[line: number, wide: number]> {
    for (const { hash, from, to, wide, along } of this.all)
      for (
        let line = geo.lineIds?.indexOf(hash) ?? -1;
        line >= 0;
        line = geo.lineIds!.indexOf(hash, line + 1)
      ) {
        const [first, last] = [geo.starts[line]!, geo.starts[line + 1]! - 1];
        // By its middle: it goes from one junction to the next.
        const [x, y] = [0, 1].map((axis) => (geo.coords[first * 2 + axis]! + geo.coords[last * 2 + axis]!) / 2) as [number, number]; // prettier-ignore
        const at = along(tileToLngLat(tile, { x, y }));
        if (at > from && at < to) yield [line, wide];
      }
  }

  /** Has the streets of a tile be as wide as they are now, and says whether any was not. */
  fit(tile: TileId, geo: LifeGeometry): boolean {
    const own = before.get(geo);
    const now = new Map(this.of(tile, geo));
    if (!own && !now.size) return false;
    const widths = new Map(own);
    for (const line of now.keys()) if (!widths.has(line)) widths.set(line, geo.widths[line]!);
    let other = false;
    for (const [line, width] of widths) {
      const next = now.get(line) ?? width;
      other ||= next !== geo.widths[line];
      geo.widths[line] = next;
    }
    before.set(geo, widths);
    return other;
  }
}
