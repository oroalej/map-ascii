import type { Position } from 'geojson';
import { describe, expect, it } from 'vitest';
import { largestFree, yardOf, type Obstacles } from './yards';

const DEGREE = 111_320;
/** So many meters east and north of the equator's start. */
const at = (x: number, y: number): Position => [x / DEGREE, y / DEGREE];
const box = (west: number, south: number, east: number, north: number) => [
  ...[at(west, south), at(east, south), at(east, north), at(west, north), at(west, south)],
];
const building = (ring: Position[]) => ({ ring, building: true, round: 2.5 });
const school = { id: 'school', rings: [box(0, 0, 80, 60)] };
/** A long building along the northern edge. */
const wing = building(box(5, 46, 75, 56));
const bare: Obstacles = { rings: [wing], lines: [], dots: [] };

describe('a school’s yard', () => {
  it('is the open ground before its building, with the flag between that and the pupils', () => {
    const yard = yardOf(school, bare)!;
    expect(yard).toMatchObject({ school: 'school', faces: 0, size: [44, 30] });
    const [x, y] = [yard.at[0] * DEGREE, yard.at[1] * DEGREE];
    expect(x).toBeCloseTo(40, 0);
    // Its northern edge is as near to the wall as anybody stands.
    expect(y + 15).toBeGreaterThan(41);
    expect(y + 15).toBeLessThan(44.5);
    expect(yard.pole[0]).toBeCloseTo(0);
    expect(yard.pole[1]).toBeLessThan(-11);
    // The door is up there.
    expect(yard.doors).toHaveLength(1);
    expect(yard.doors[0]![1]).toBeLessThan(-15);
  });

  it('keeps off trees, roads and water, and has none where there is no room', () => {
    const line = { line: [at(0, 20), at(80, 20)], round: 3 };
    const cut = yardOf(school, { ...bare, lines: [line] })!;
    const south = cut.at[1] * DEGREE - cut.size[1] / 2;
    expect(south).toBeGreaterThanOrEqual(22.5);
    const forest = Array.from({ length: 80 }, (_, i) => ({ at: at((i % 10) * 8 + 4, Math.floor(i / 10) * 8 + 2), round: 9 })); // prettier-ignore
    expect(yardOf(school, { ...bare, dots: forest })).toBeUndefined();
  });

  it('has the flag aside of a tree, or on the other side of the yard if trees line this one', () => {
    const one = yardOf(school, { ...bare, dots: [{ at: at(40, 45), round: 3.5 }] })!;
    expect(one.faces).toBe(0);
    expect(Math.abs(one.pole[0])).toBeGreaterThan(2);
    const row = Array.from({ length: 20 }, (_, i) => ({ at: at(i * 4 + 2, 45), round: 5 }));
    const turned = yardOf(school, { ...bare, dots: row })!;
    expect(turned.faces).toBe(2);
    expect(turned.pole[1]).toBeGreaterThan(5);
  });

  it('counts only near a place that is given', () => {
    const near = at(12, 12) as [number, number];
    const yard = yardOf({ ...school, near }, bare)!;
    expect(yard.at[0] * DEGREE + yard.size[0] / 2).toBeLessThanOrEqual(43);
  });
});

it('finds the largest rectangle of free squares, no longer than counts', () => {
  const rows = ['..#..', '.....', '.....', '#....'].map((row) => [...row].map((c) => c === '.'));
  expect(largestFree(rows, [9, 9])).toMatchObject({ col: 1, row: 1, cols: 4, rows: 3 });
  // Four rows of two, of which there is one place; three of any width are no more than two wide.
  expect(largestFree(rows, [2, 9])).toMatchObject({ cols: 2, rows: 4 });
});
