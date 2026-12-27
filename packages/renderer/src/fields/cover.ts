/** Where there is farmland, off the tiles that are in: what tells a paddy from the road beside it. */
import { lngLatToTile, TILE_EXTENT } from '@atlas/shared';
import { ringsOf } from '../life/areas';
import { unpackFootprints, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import type { TilePoint } from '../raster/geometry';
import type { Spot } from './land';

/** Squares a tile is divided in, each way: a little over 2 m at the zoom that people are out. */
const SQUARES = 256;
const UNITS = TILE_EXTENT / SQUARES;

/** Marks the squares whose middle is in an area, with its holes left out. */
export function fill(
  squares: Uint8Array,
  rings: readonly (readonly TilePoint[])[],
  mark: 0 | 1,
): void {
  let [top, bottom] = [Infinity, -Infinity];
  for (const { y } of rings[0] ?? []) [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  const from = rowAfter(top),
    to = Math.min(SQUARES - 1, Math.floor(bottom / UNITS - 0.5));
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[j]!, ring[i]!];
      const last = Math.min(to, rowAfter(Math.max(a.y, b.y)) - 1);
      for (let row = Math.max(from, rowAfter(Math.min(a.y, b.y))); row <= last; row++)
        crossed[row]![counts[row]!++] =
          a.x + (((row + 0.5) * UNITS - a.y) / (b.y - a.y)) * (b.x - a.x);
    }
  for (let row = from; row <= to; row++) {
    const crossings = crossed[row]!;
    const count = counts[row]!;
    counts[row] = 0;
    if (count > 2) sortFirst(crossings, count);
    for (let i = 0; i + 1 < count; i += 2) {
      const [a, b] = [crossings[i]!, crossings[i + 1]!];
      const left = Math.max(0, Math.ceil(Math.min(a, b) / UNITS - 0.5)),
        right = Math.min(SQUARES - 1, Math.floor(Math.max(a, b) / UNITS - 0.5));
      if (left <= right) squares.fill(mark, row * SQUARES + left, row * SQUARES + right + 1);
    }
  }
}
/** The first row whose middle is at a height or below it, on the tile. */
const rowAfter = (y: number) => Math.max(0, Math.ceil(y / UNITS - 0.5));
/** Where the rings of the area that is filled cross the middle of each row, while it is. */
const crossed = Array.from({ length: SQUARES }, (): number[] => []);
/** How many there are now: the lists keep their room for the next area. */
const counts = new Uint16Array(SQUARES);
/** Sorts the first few of a list: there are hardly ever more than a handful. */
function sortFirst(list: number[], count: number) {
  for (let i = 1; i < count; i++) {
    const own = list[i]!;
    let at = i;
    for (; at > 0 && list[at - 1]! > own; at--) list[at] = list[at - 1]!;
    list[at] = own;
  }
}

const made = new WeakMap<LifeGeometry, Uint8Array>();
function squaresOf(life: LifeGeometry): Uint8Array {
  let squares = made.get(life);
  if (squares) return squares;
  made.set(life, (squares = new Uint8Array(SQUARES * SQUARES)));
  // What was mapped as one field comes in slivers that touch: together they are the field.
  for (const { kind, rings } of unpackFootprints(life.fields))
    if (kind === 'farmland') fill(squares, rings, 1);
  // A hut, a pond; and a street, as fields that no map has go on under it (raster/greens.ts).
  if (squares.includes(1))
    for (const rings of ringsOf(life, ['blocked', 'carriageway'])) fill(squares, rings, 0);
  return squares;
}

const farmed = new WeakMap<LifeGeometry, boolean>();
const hasFields = (life: LifeGeometry) => {
  let has = farmed.get(life);
  if (has === undefined) farmed.set(life, (has = squaresOf(life).includes(1)));
  return has;
};

export class Cover {
  private tiles: ReadonlyMap<string, LifeTile>;
  /** Tiles of several zooms lie over each other while they load: the closest know best. */
  private zooms: readonly number[];
  private last: LifeTile | undefined;
  constructor(
    tiles: readonly LifeTile[],
    /** Whether tractors work it there (grounds/tilled/): then it is no farm's. */
    private taken: (place: Spot) => boolean = () => false,
  ) {
    this.zooms = [...new Set(tiles.map(({ tile }) => tile.z))].sort((a, b) => b - a);
    this.tiles = new Map(tiles.map((at) => [`${at.tile.z}/${at.tile.x}/${at.tile.y}`, at]));
  }
  /** Whether there is any farmland in the tiles at these places, or it isn't known yet. */
  near(places: readonly Spot[]): boolean {
    return places.some((at) => {
      const life = this.tileAt(at)?.found.life;
      return !life || hasFields(life);
    });
  }
  /** Whether it is farmland there, or undefined where no tile says so yet. */
  at(place: Spot): boolean | undefined {
    const tile = this.tileAt(place);
    if (!tile) return undefined;
    if (this.taken(place)) return false;
    const [col, row] = tile.into.map((at) => Math.min(SQUARES - 1, Math.floor(at / UNITS))) as [number, number]; // prettier-ignore
    return squaresOf(tile.found.life)[row * SQUARES + col] === 1;
  }
  /** The closest tile that has a place, and where in it that is. */
  private tileAt([lng, lat]: Spot): { found: LifeTile; into: Spot } | undefined {
    for (const z of this.zooms) {
      const world = lngLatToTile({ z, x: 0, y: 0 }, lng, lat);
      const [x, y] = [Math.floor(world.x / TILE_EXTENT), Math.floor(world.y / TILE_EXTENT)];
      // Most often it is the one that was asked for last.
      const { last } = this;
      const same = last?.tile.z === z && last.tile.x === x && last.tile.y === y;
      const found = same ? last : this.tiles.get(`${z}/${x}/${y}`);
      if (found) this.last = found;
      if (found) return { found, into: [world.x - x * TILE_EXTENT, world.y - y * TILE_EXTENT] };
    }
    return undefined;
  }
}
