/** Where there is farmland, off the tiles that are in: what tells a paddy from the road beside it. */
import { lngLatToTile, TILE_EXTENT } from '@atlas/shared';
import { areasOf } from '../life/areas';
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
  const from = Math.max(0, Math.ceil(top / UNITS - 0.5)),
    to = Math.min(SQUARES - 1, Math.floor(bottom / UNITS - 0.5));
  for (let row = from; row <= to; row++) {
    const y = (row + 0.5) * UNITS;
    const crossings: number[] = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = [ring[j]!, ring[i]!];
        if (a.y > y !== b.y > y) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const left = Math.max(0, Math.ceil(crossings[i]! / UNITS - 0.5)),
        right = Math.min(SQUARES - 1, Math.floor(crossings[i + 1]! / UNITS - 0.5));
      if (left <= right) squares.fill(mark, row * SQUARES + left, row * SQUARES + right + 1);
    }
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
    for (const { kind, rings } of areasOf(life) ?? [])
      if (kind === 'blocked' || kind === 'carriageway') fill(squares, rings, 0);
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
      const found = this.tiles.get(`${z}/${x}/${y}`);
      if (found) return { found, into: [world.x - x * TILE_EXTENT, world.y - y * TILE_EXTENT] };
    }
    return undefined;
  }
}
