/**
 * The block round a streetlight, which a brownout darkens (power.ts): the ground on its side of the
 * street, out to the middles of the streets about it. Worked out once for each brownout.
 */
import { MERCATOR_METERS } from '@atlas/shared';
import { project, TILE_SIZE } from '../camera';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import { placeSeed } from '../life/lights';
import { random } from '../life/random';
import { EXTENT } from '../raster/tile-space';
import type { TileId } from '../tiles';
import type { Block } from './outage';

type LngLat = readonly [number, number];
export type StreetTile = {
  tile: TileId;
  life: Pick<LifeGeometry, 'coords' | 'starts' | 'kinds'>;
};

/**
 * A cell's side, m, and how many of them a side of the grid has. A block smaller than `least`, m²,
 * takes in the next one, and of a block that somebody clicked, which is to be that one alone, one
 * smaller than `clicked`; none is larger than `most`. It ends `reach` m from the lamp where no
 * street does it, less up to `ragged` m, or the dark would have a round edge.
 */
export const BLOCK = {
  cell: 2.5,
  size: 128,
  least: 6000,
  clicked: 1500,
  most: 30_000,
  reach: 110,
  ragged: 20,
} as const;
export const CELL = BLOCK.cell;
const SIZE = BLOCK.size;
const CELLS = SIZE * SIZE;
/** The lamp's own cell is in the middle. */
const MIDDLE = SIZE / 2;
const HERE = MIDDLE * SIZE + MIDDLE;
const SIDES = [1, -1, SIZE, -SIZE] as const;
const AROUND = [...SIDES, SIZE + 1, SIZE - 1, 1 - SIZE, -SIZE - 1] as const;

/** What ends a block always, and what only one that is large enough. */
export const FIRM = 2,
  SOFT = 1;
const ENDS: Partial<Record<number, number>> = {
  [LifeLine.roadMajor]: FIRM,
  [LifeLine.roadMid]: FIRM,
  [LifeLine.river]: FIRM,
  [LifeLine.rail]: FIRM,
  [LifeLine.roadMinor]: SOFT,
};

/** A grid of `size` cells to a side with the lamp's own in the middle, and nothing in it yet. */
export function gridRound(at: LngLat, size: number): Block {
  const [x, y] = project(...at, 0);
  const step = (CELL * TILE_SIZE) / (MERCATOR_METERS * Math.cos((at[1] * Math.PI) / 180));
  return {
    west: x - (size / 2 + 0.5) * step,
    north: y - (size / 2 + 0.5) * step,
    step,
    size,
    order: new Uint8Array(size * size),
    far: 0,
  };
}

/** The middles of the streets on the grid, without a gap: from cell to cell they touch at least by a corner. */
export function streetLines(
  tiles: readonly StreetTile[],
  { west, north, step, size }: Block,
  ends = ENDS,
): Uint8Array {
  const lines = new Uint8Array(size * size);
  for (const { tile, life } of tiles) {
    const across = TILE_SIZE / 2 ** tile.z;
    const place = (v: number) => [
      ((tile.x + life.coords[v * 2]! / EXTENT) * across - west) / step,
      ((tile.y + life.coords[v * 2 + 1]! / EXTENT) * across - north) / step,
    ];
    life.kinds.forEach((kind, line) => {
      const end = ends[kind];
      if (!end) return;
      for (let v = life.starts[line]! + 1; v < life.starts[line + 1]!; v++) {
        const [ax, ay] = place(v - 1) as [number, number],
          [bx, by] = place(v) as [number, number];
        if (Math.max(ax, bx) < 0 || Math.min(ax, bx) >= size) continue;
        if (Math.max(ay, by) < 0 || Math.min(ay, by) >= size) continue;
        const count = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
        for (let i = 0; i <= count; i++) {
          const col = Math.floor(ax + ((bx - ax) * i) / count),
            row = Math.floor(ay + ((by - ay) * i) / count);
          if (col < 0 || row < 0 || col >= size || row >= size) continue;
          const at = row * size + col;
          lines[at] = Math.max(lines[at]!, end);
        }
      }
    });
  }
  return lines;
}

/** Too far from the lamp: by squares of some meters, each with a reach of its own. */
function tooFar(cell: number): boolean {
  const col = cell % SIZE,
    row = Math.floor(cell / SIZE);
  const away = Math.hypot(col - MIDDLE, row - MIDDLE) * CELL;
  if (away <= BLOCK.reach - BLOCK.ragged) return false;
  return away > BLOCK.reach - BLOCK.ragged * random(placeSeed(col >> 2, row >> 2))();
}

/** `center` is the middle of the lamp's own street. */
export type BlockLamp = { at: LngLat; center: LngLat };
/** The cell so many off the street on the lamp's side: a narrow one's own line might be right under the lamp. */
export function besideStreet({ at, center }: BlockLamp, size: number, far = 1.5): number {
  const [x, y] = project(...at, 0),
    [cx, cy] = project(...center, 0);
  const off = far / (Math.hypot(x - cx, y - cy) || 1);
  const [col, row] = [Math.round((x - cx) * off), Math.round((y - cy) * off)];
  return (size / 2 + row) * size + size / 2 + col;
}

/** The block on the lamp's side of its street. */
export function blockAround(lamp: BlockLamp, tiles: readonly StreetTile[]): Block {
  const block = gridRound(lamp.at, SIZE);
  return filled(block, streetLines(tiles, block), besideStreet(lamp, SIZE), BLOCK.least);
}

/** The block a place is in; of one in the street the nearest beside it. */
export function blockAt(at: LngLat, tiles: readonly StreetTile[]): Block {
  const block = gridRound(at, SIZE);
  const lines = streetLines(tiles, block);
  for (let far = 0; far < 4; far++)
    for (let row = -far; row <= far; row++)
      for (let col = -far; col <= far; col++) {
        const cell = HERE + row * SIZE + col;
        if (Math.max(Math.abs(row), Math.abs(col)) === far && !lines[cell])
          return filled(block, lines, cell, BLOCK.clicked);
      }
  return filled(block, lines, HERE, BLOCK.clicked);
}

/** All that is reached `from` a cell, and on across small streets while it is less than `least`, m². */
function filled(block: Block, lines: Uint8Array, begins: number, least: number): Block {
  const { order } = block;

  const inside = new Uint8Array(CELLS);
  /** Where a small street was in the way, the nearest first. */
  const gates: number[] = [];
  let count = 0;
  // Never by a corner: that would slip through a street that runs at a slant.
  const fill = (from: number) => {
    const found = [from];
    inside[from] = 1;
    for (const cell of found)
      for (const side of SIDES) {
        const to = cell + side;
        if (inside[to] || count * CELL * CELL >= BLOCK.most) continue;
        if (lines[to]) {
          if (lines[to] === SOFT) gates.push(to);
        } else if (!tooFar(to)) {
          inside[to] = 1;
          count++;
          found.push(to);
        }
      }
  };
  fill(begins);
  // This one grows as it goes.
  for (const gate of gates) {
    if (count * CELL * CELL >= least) break;
    if (!inside[gate]) fill(gate);
  }

  // As far as the middle of the streets, and the lamp's own place in any case.
  const kerbs = [HERE];
  lines.forEach((line, cell) => {
    if (line && SIDES.some((side) => inside[cell + side])) kerbs.push(cell);
  });
  for (const cell of kerbs) inside[cell] = 1;

  // How far each is on foot: with the corners at every other step, which comes out as good as round.
  // A click may be in the middle of a crossing, with the block farther off.
  const from = SIDES.some((side) => inside[HERE + side]) ? HERE : begins;
  const rings = [[from]];
  order[HERE] = order[from] = 1;
  for (let last = rings[0]!; last.length; last = rings.at(-1)!) {
    const next: number[] = [];
    for (const cell of last)
      for (const by of rings.length % 2 ? SIDES : AROUND)
        if (inside[cell + by] && !order[cell + by]) {
          order[cell + by] = 1;
          next.push(cell + by);
        }
    rings.push(next);
  }
  // The last one is empty.
  const most = Math.max(1, rings.length - 2);
  rings.forEach((ring, i) => {
    for (const cell of ring) order[cell] = Math.max(1, Math.round((255 * i) / most));
  });
  return { ...block, far: most * CELL };
}
