import { describe, expect, it } from 'vitest';
import { deckBands, deckJoints, findDecks, packDecks, type Crossing } from './bridges';
import { DECK, DeckKind, FAR_END } from './deck-records';
import { ROAD_STRIDE } from './road-records';
import type { TilePoint } from './tile-space';

/** A unit is half a meter. */
const UNIT = 0.5;
const EXTENT = 4096;
const at = (x: number, y: number): TilePoint => ({ x, y });
/** A river from north to south, 40 m wide. */
const river = [[at(1000, -100), at(1080, -100), at(1080, 4200), at(1000, 4200)]];
const over = (y: number, more: Partial<Crossing> = {}): Crossing => ({
  points: [at(800, y), at(1300, y)],
  half: 3.5,
  kind: DeckKind.road,
  tag: 0,
  ...more,
});
const find = (ways: Crossing[], waters = [river], creeks = [] as never[]) =>
  findDecks(ways, waters, creeks, UNIT);

describe('findDecks', () => {
  it('has a deck over the water and onto both banks, with a walk on either side', () => {
    const [deck, ...more] = find([over(500, { tag: 7 })]);
    expect(more).toEqual([]);
    expect(deck).toMatchObject({ tag: 7, slab: false, half: 3.5 + DECK.walk, road: 3.5, ends: [true, true] }); // prettier-ignore
    const [from, to] = [deck!.points[0]!, deck!.points.at(-1)!];
    expect(from.x).toBeLessThan(1000);
    expect(from.x).toBeGreaterThan(990);
    expect(to.x).toBeGreaterThan(1080);
    expect(to.x).toBeLessThan(1090);
  });

  it('has none for a street along the bank, nor for one that stops short of the water', () => {
    const along = over(0, { points: [at(1002, 100), at(1002, 900)] });
    expect(find([along, over(500, { points: [at(800, 500), at(960, 500)] })])).toEqual([]);
  });

  it('is one bridge over an islet, and two over an island', () => {
    const second = (x: number) => [[at(x, 0), at(x + 60, 0), at(x + 60, 1000), at(x, 1000)]];
    expect(find([over(500)], [river, second(1086)])).toHaveLength(1);
    expect(find([over(500)], [river, second(1140)])).toHaveLength(2);
  });

  it('lays a slab over a creek that is only a line, but not where the way runs along it', () => {
    const creek = { points: [at(1000, 0), at(1000, 1000)], width: 1 };
    const [slab] = findDecks([over(500)], [], [creek], UNIT);
    expect(slab).toMatchObject({ slab: true, half: 3.5 + DECK.slab });
    const beside = over(0, { points: [at(990, 0), at(1010, 1000)] });
    expect(findDecks([beside], [], [creek], UNIT)).toEqual([]);
  });

  it('leaves out a walk that is mapped beside the street, but not one of its own', () => {
    const walk = (y: number) => over(y, { half: DECK.foot, kind: DeckKind.foot });
    expect(find([over(500), walk(508)])).toHaveLength(1);
    expect(find([over(500), walk(560)])).toHaveLength(2);
  });
});

it('packs what is in the tile, and says where the bridge goes on past its edge', () => {
  const water = [[at(-300, 0), at(200, 0), at(200, 1000), at(-300, 1000)]];
  const decks = find([over(500, { points: [at(-150, 500), at(600, 500)] })], [water]);
  const records = packDecks(decks, UNIT, EXTENT, { z: 16, x: 1, y: 0 })!;
  expect(records).toHaveLength(ROAD_STRIDE);
  const [ax, , bx, , half, road, code, , since, left] = records;
  expect([ax, bx! > 200, half, road, code]).toEqual([0, true, 5, 3.5, DeckKind.road]);
  // Its way starts on it, 75 m before the tile.
  expect(since).toBeCloseTo(75 + FAR_END);
  expect(left).toBeCloseTo(0);
  expect(packDecks([], UNIT, EXTENT, { z: 16, x: 0, y: 0 })).toBeUndefined();
});

it('has a joint at each end of a road bridge that is in the tile, and none on a slab', () => {
  const joints = deckJoints(find([over(500)]), UNIT, EXTENT)!;
  expect(joints).toHaveLength(8);
  expect(Math.abs(joints[1]! - joints[3]!) * UNIT).toBeCloseTo(2 * (3.5 + DECK.walk));
  const [deck] = find([over(500)]);
  expect(deckJoints([{ ...deck!, slab: true }], UNIT, EXTENT)).toBeUndefined();
  expect(deckJoints([{ ...deck!, kind: DeckKind.rail }], UNIT, EXTENT)).toBeUndefined();
  expect(deckJoints([{ ...deck!, ends: [true, false] }], UNIT, EXTENT)).toHaveLength(4);
});

it('goes on from one tile to the next with its posts, and to another zoom', () => {
  // A bridge that goes a little down over the edge of two tiles, each with a rounding of its own.
  const water = (x: number) => [[at(x - 700, 0), at(x + 700, 0), at(x + 700, 4096), at(x - 700, 4096)]]; // prettier-ignore
  const pack = (x0: number, points: TilePoint[], z = 16, x = 55200) =>
    packDecks(find([over(0, { points })], [water(x0)]), UNIT, EXTENT, { z, x, y: 30250 })!;
  const one = pack(4096, [at(3200, 500), at(4160, 541)]),
    other = pack(0, [at(-64, 537), at(900, 579)], 16, 55201);
  const ends = one[7]! + (one[2]! - one[0]!) * UNIT;
  expect(one[2]).toBe(4096);
  expect(other[0]).toBe(0);
  const starts = other[7]!;
  // Counted from the same place, or anew at the edge where the count starts again.
  const wrap = 24_000 * UNIT;
  expect(Math.abs(((((ends - starts) % wrap) + wrap * 1.5) % wrap) - wrap / 2)).toBeLessThan(0.5);
  // The same places in a tile twice as large.
  const far = packDecks(
    findDecks([over(0, { points: [at(1600, 250), at(2080, 270)] })], [[[at(1700, 0), at(2048, 0), at(2048, 900), at(1700, 900)]]], [], 2 * UNIT), // prettier-ignore
    2 * UNIT,
    EXTENT,
    { z: 15, x: 27600, y: 15125 }, // prettier-ignore
  )!;
  const near = packDecks(
    find([over(0, { points: [at(3200, 500), at(4160, 540)] })], [[[at(3400, 0), at(4096, 0), at(4096, 1800), at(3400, 1800)]]]), // prettier-ignore
    UNIT,
    EXTENT,
    { z: 16, x: 55200, y: 30250 }, // prettier-ignore
  )!;
  expect(far[7]! - far[0]! * 2 * UNIT).toBeCloseTo(near[7]! - near[0]! * UNIT, 1);
});

it('is whole where its way stops on the bank, and goes on where that stops over the water', () => {
  const ends = (from: number, to: number) =>
    find([over(0, { points: [at(from, 500), at(to, 500)] })])[0]?.ends;
  expect(ends(800, 1081)).toEqual([true, true]);
  expect(ends(999, 1300)).toEqual([true, true]);
  expect(ends(800, 1060)).toEqual([true, false]);
});

it('fills the cells beside the street, and all of a footbridge', () => {
  const [road] = find([over(500)]),
    [foot] = find([over(500, { kind: DeckKind.foot, half: 0.9 })]);
  expect(deckBands(road!)).toEqual([
    [3.3, 5],
    [-5, -3.3],
  ]);
  expect(deckBands(foot!)).toEqual([[-0.9, 0.9]]);
});
