/**
 * What thunder does to the dogs (SPEC.md §4 "Lightning"): the ones nearest to the middle of the view
 * bark at it, one after another, and whoever was lying down gets up for it. A bolt right here also
 * startles the people nearest to it.
 */
import { lngLatToTile } from '../raster/geometry';
import type { LngLatBounds } from './procession';
import type { Mover, TileLife } from './simulate';

export const THUNDER = {
  /** So many dogs bark at most, and the first this long after it, seconds. */
  dogs: 6,
  after: 0.4,
  /** And at night so long after it others go on with it, from yard to yard (barking.ts), s. */
  goesOn: 2.6,
  /** So many people say what a fright it gave them, at most so far from the middle, m. */
  people: 3,
  reach: 50,
} as const;

/** Tells each strike's thunder from the last one's: it is told of for a while (`rollingIn`). */
export class Thunder {
  /** The last one, once the map has been looked at: what rolls when it opens came before that. */
  private last: { strike: number | undefined } | undefined;

  comes(strike: number | undefined): boolean {
    const { last } = this;
    if (!last || strike !== undefined) this.last = { strike };
    return !!last && strike !== undefined && strike !== last.strike;
  }
}

/** The dogs that bark at it, the nearest first, of those `free` to. */
export function thunderstruck(
  tiles: Iterable<TileLife>,
  [west, south, east, north]: LngLatBounds,
  free: (life: TileLife, dog: Mover) => boolean,
): { life: TileLife; dog: Mover }[] {
  const near = [];
  for (const life of tiles) {
    const middle = lngLatToTile(life.tile, (west + east) / 2, (south + north) / 2);
    for (const dog of life.movers)
      if (dog.kind === 'dog' && free(life, dog)) {
        const meters = Math.hypot(dog.x - middle.x, dog.y - middle.y) / life.perMeter;
        near.push({ life, dog, meters });
      }
  }
  return near.sort((a, b) => a.meters - b.meters || a.dog.rank - b.dog.rank).slice(0, THUNDER.dogs);
}
