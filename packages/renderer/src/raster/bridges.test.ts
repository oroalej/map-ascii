import { describe, expect, it } from 'vitest';
import { deckGround, deckJoints, findDecks, packDecks, type Crossing } from './bridges';
import { DECK, DECK_CODE, DeckKind, FAR_END } from './deck-records';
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
  const records = packDecks(decks, UNIT, EXTENT, at(4096, 0))!;
  expect(records).toHaveLength(ROAD_STRIDE);
  const [ax, , bx, , half, road, code, , since, left] = records;
  expect([ax, bx! > 200, half, road, code]).toEqual([0, true, 5, 3.5, DeckKind.road]);
  // Its way starts on it, 75 m before the tile.
  expect(since).toBeCloseTo(75 + FAR_END);
  expect(left).toBeCloseTo(0);
  expect(packDecks([], UNIT, EXTENT, at(0, 0))).toBeUndefined();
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

it('fills the cells beside the street, and all of a footbridge', () => {
  const bands = (kind: DeckKind, half: number) => {
    const out: (readonly TilePoint[])[] = [];
    for (const deck of find([over(500, { kind, half })])) deckGround(deck, UNIT, (ring) => out.push(ring)); // prettier-ignore
    return out.map((ring) => ring.map(({ y }) => (y - 500) * UNIT));
  };
  const [one, other] = bands(DeckKind.road, 3.5);
  expect(Math.max(...one!.map(Math.abs))).toBeCloseTo(5);
  expect(Math.min(...one!.map(Math.abs))).toBeCloseTo(3.3);
  expect(Math.sign(one![0]!)).toBe(-Math.sign(other![0]!));
  expect(bands(DeckKind.foot, 0.9)).toHaveLength(1);
  expect(DECK_CODE.kinds & DECK_CODE.slab).toBe(0);
});
