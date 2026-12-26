import { TILE_EXTENT } from '@atlas/shared';
import { expect, it } from 'vitest';
import { packAreas } from '../life/areas';
import { packFootprints, type LifeArea, type LifeField, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import type { TilePoint } from '../raster/geometry';
import { tileToLngLat } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { Cover, fill } from './cover';

const HOME: TileId = { z: 16, x: 55196, y: 30275 };
type Ring = readonly (readonly [number, number])[];
const ringOf = (ring: Ring): TilePoint[] => ring.map(([x, y]) => ({ x, y }));
const box = (left: number, top: number, right: number, bottom: number): Ring => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];
const field = (...rings: Ring[]): LifeField => ({ kind: 'farmland', rings: rings.map(ringOf) }) as LifeField; // prettier-ignore
const tileOf = (
  fields: LifeField[],
  { tile = HOME, areas }: { tile?: TileId; areas?: LifeArea[] } = {},
): LifeTile => ({
  key: `${tile.z}/${tile.x}/${tile.y}`,
  tile,
  life: { fields: packFootprints(fields), ...(areas && { areas }) } as unknown as LifeGeometry,
});
/** Whether it is farmland at a place of a tile, in the tile's own units. */
const read = (cover: Cover, x: number, y: number, tile = HOME) =>
  cover.at(tileToLngLat(tile, { x, y }));

it('knows a field from what is beside it, and from a hole in it', () => {
  const cover = new Cover([
    tileOf([field(box(1000, 1000, 3000, 3000), box(1800, 1800, 2200, 2200))]),
  ]);
  for (const [x, y, on] of [
    [1100, 1100, true],
    [2900, 1500, true],
    [2000, 1700, true],
    [2000, 2000, false],
    [900, 2000, false],
    [2000, 3100, false],
    [10, 10, false],
  ] as const)
    expect(read(cover, x, y), `${x} ${y}`).toBe(on);
});

it('leaves out a hut, a pond and a street, and takes no lawn for a field', () => {
  const hut = { kind: 'blocked', rings: [ringOf(box(1000, 1000, 1200, 1200))] } as LifeArea;
  const street = { kind: 'carriageway', rings: [ringOf(box(2000, 0, 2100, 4096))] } as LifeArea;
  const path = { kind: 'crossing', rings: [ringOf(box(3000, 3000, 3200, 3200))] } as LifeArea;
  const lawn = { ...field(box(0, 0, 900, TILE_EXTENT)), kind: 'grass' } as LifeField;
  const packed = tileOf([field(box(900, 0, 4096, 4096)), lawn], { areas: [hut, street, path] });
  // As the tile worker sends it.
  packAreas(packed.life);
  expect(packed.life.areas).toBeUndefined();
  for (const tile of [
    tileOf([field(box(900, 0, 4096, 4096)), lawn], { areas: [hut, street, path] }),
    packed,
  ]) {
    // prettier-ignore
    const cover = new Cover([tile]);
    expect(read(cover, 1100, 1100)).toBe(false);
    expect(read(cover, 1300, 1100)).toBe(true);
    expect(read(cover, 3100, 3100)).toBe(true);
    expect(read(cover, 2050, 1300)).toBe(false);
    expect(read(cover, 400, 400)).toBe(false);
  }
});

it('makes one field of slivers that touch, however they are cut', () => {
  // Along lines that fall right on the middle of a square, between two, and aslant.
  const slivers: LifeField[] = [];
  const edges = [0, 8, 24, 25, 37.5, 40, 56, 311, 312, 1000.5, 2056, 4096];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [left, right] = [edges[i]!, edges[i + 1]!];
    slivers.push(field([[left, 0], [right, 0], [left, 2048]])); // prettier-ignore
    slivers.push(field([[right, 0], [right, 2048], [left, 2048]])); // prettier-ignore
  }
  const cover = new Cover([tileOf(slivers)]);
  const gaps: string[] = [];
  for (let y = 8; y < 2048; y += 16)
    for (let x = 8; x < TILE_EXTENT; x += 16) if (!read(cover, x, y)) gaps.push(`${x} ${y}`);
  expect(gaps).toEqual([]);
  expect(read(cover, 500, 2100)).toBe(false);
});

it('stays inside the tile, whatever reaches over its edge', () => {
  const cover = new Cover([tileOf([field(box(-500, -500, 100, 5000)), field(box(4000, 200, 9000, 300))])]); // prettier-ignore
  expect(read(cover, 0.01, 0.01)).toBe(true);
  expect(read(cover, 50, 4095.9)).toBe(true);
  expect(read(cover, 4095.9, 250)).toBe(true);
  expect(read(cover, 200, 250)).toBe(false);
  // The end of one row is not the start of the next.
  expect(read(cover, 4095, 1000)).toBe(false);
});

it('says nothing of where no tile is in', () => {
  expect(read(new Cover([]), 2000, 2000)).toBeUndefined();
  const cover = new Cover([tileOf([field(box(0, 0, 4096, 4096))])]);
  expect(read(cover, 2000, 2000)).toBe(true);
  expect(read(cover, 4097, 2000)).toBeUndefined();
  expect(read(cover, 2000, -1)).toBeUndefined();
  // A tile without a field is known to have none.
  expect(read(new Cover([tileOf([])]), 2000, 2000)).toBe(false);
});

it('goes by the closest tile there is of a place, and by a coarser one where it has yet to load', () => {
  const [x, y] = [HOME.x >> 1, HOME.y >> 1];
  const coarse = { z: 15, x, y };
  const closer = { z: 16, x: x * 2, y: y * 2 };
  // From afar all of it is a field; from close by, a house stands in the quarter that is in.
  const whole = tileOf([field(box(0, 0, 4096, 4096))], { tile: coarse });
  const quarter = tileOf([field(box(0, 0, 4096, 4096), box(1000, 1000, 2000, 2000))], { tile: closer }); // prettier-ignore
  for (const tiles of [
    [whole, quarter],
    [quarter, whole],
  ]) {
    const cover = new Cover(tiles);
    expect(read(cover, 1500, 1500, closer)).toBe(false);
    expect(read(cover, 500, 500, closer)).toBe(true);
    expect(read(cover, 3000, 3000, coarse)).toBe(true);
    expect(read(cover, 5000, 3000, coarse)).toBeUndefined();
  }
  // And the other way round, a finer one that is left over says nothing of its neighbors.
  const bare = new Cover([quarter, tileOf([], { tile: coarse })]);
  expect(read(bare, 500, 500, closer)).toBe(true);
  expect(read(bare, 3000, 3000, coarse)).toBe(false);
});

it('marks the squares whose middle is inside a ring, and takes one with no points', () => {
  const squares = new Uint8Array(256 * 256);
  fill(squares, [], 1);
  fill(squares, [[]], 1);
  expect(squares.every((square) => !square)).toBe(true);
  // A triangle of half the tile.
  fill(squares, [ringOf([[0, 0], [4096, 0], [0, 4096]])], 1); // prettier-ignore
  const filled = squares.reduce((sum, square) => sum + square, 0);
  expect(filled / squares.length).toBeCloseTo(0.5, 2);
  expect([squares[0], squares[255], squares[255 * 256 + 255]]).toEqual([1, 1, 0]);
  fill(squares, [ringOf(box(0, 0, 160, 160))], 0);
  expect([squares[9], squares[10], squares[9 * 256 + 9], squares[10 * 256 + 9]]).toEqual([0, 1, 0, 1]); // prettier-ignore
});
