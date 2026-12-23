import { expect, it } from 'vitest';
import { classId, classTally } from './classes';
import type { StreetFixture } from './life/fixtures';
import {
  classCover,
  classesNearby,
  density,
  fireworkBursts,
  fixturePlaces,
  groundUnder,
} from './surroundings';

it('shares the view out by class, empty cells included', () => {
  const ids = [classId('water_river'), classId('water_river'), classId('building'), 0];
  const texels = new Uint8Array(ids.flatMap((id) => [id, 0, 0, 255]));
  expect(classCover(classTally(texels))).toEqual({ water_river: 0.5, building: 0.25 });
});

it('says what lies around the middle of the view, the nearer the more, and on which side', () => {
  const [river, house, tree] = [classId('water_river'), classId('building'), classId('trees')];
  const read = (rows: number[][]) => new Uint8Array(rows.flat().flatMap((id) => [id, 0, 0, 255]));
  const rows = [
    [river, 0, 0, 0, tree],
    [river, 0, house, house, tree],
    [river, 0, 0, 0, tree],
  ];
  const near = classesNearby(read(rows), 5, { w: 50, h: 50 });
  expect(near.building!.share).toBeGreaterThan(5 * near.trees!.share);
  expect(near.building!.side).toBeGreaterThan(0);
  expect(near.trees!.side).toBeCloseTo(1);
  expect(near.water_river!.side).toBeCloseTo(-1);
  expect(near.park).toBeUndefined();
  // From farther up the same cells are out of earshot.
  const far = classesNearby(read(rows), 5, { w: 130, h: 130 });
  expect(Object.keys(far)).toEqual(['building']);
  // With east up, what lies south is on the right.
  const south = read([[0], [0], [house]].map((row) => [0, ...row, 0]));
  const side = (turned?: { bearing: number; width: number; height: number }) =>
    classesNearby(south, 3, { w: 50, h: 50 }, turned).building!.side;
  expect(side()).toBeCloseTo(0);
  expect(side({ bearing: Math.PI / 2, width: 1, height: 1 })).toBeCloseTo(1);
});

it('finds the ground under a crown, and the street a sidewalk runs along', () => {
  const [crown, lawn, path, road] = (['tree_crown', 'grass', 'path', 'road_minor'] as const).map(
    classId,
  ) as [number, number, number, number];
  const rows = [
    [lawn, crown, crown, 0, path, road],
    [lawn, lawn, crown, 0, path, road],
    [lawn, crown, crown, 0, path, road],
  ];
  const texels = new Uint8Array(rows.flat().flatMap((id) => [id, 0, 0, 255]));
  const under = (at: [number, number], size = 2) =>
    groundUnder(texels, 6, { w: size, h: size }, at);
  expect(under([0.5, 1.5])).toEqual({ cls: 'grass', street: false });
  expect(under([1.9, 0.1])).toEqual({ cls: 'grass', street: false });
  expect(under([4.5, 1.5])).toEqual({ cls: 'path', street: true });
  expect(under([3.5, 1.5])).toEqual({ cls: undefined, street: true });
  // Nothing but leaves for meters around.
  expect(under([2.5, 1.5], 5)).toEqual({ cls: 'tree_crown', street: false });
  expect(under([6.2, 1])).toBeUndefined();
  expect(under([-0.2, 1])).toBeUndefined();
});

it('counts the places in view per square kilometer', () => {
  const view = [0, 0, 0.01, 0.01] as const;
  const inside = { lng: 0.005, lat: 0.005 };
  expect(density([...view], [inside, inside, { lng: 0.02, lat: 0.005 }])).toBeCloseTo(1.617, 2);
  expect(density([...view], [])).toBe(0);
});

it('reports the shells that have broken, not the ones still climbing', () => {
  const shells = new Float32Array([50, 10, 7, 5, 25, 10, 8, 5, 0, 0, 0, 0]);
  const flights = new Float32Array([1.5, 1, 0.5, 1, 0, 0]);
  expect(fireworkBursts(shells, flights, { width: 100, height: 100 })).toEqual([
    { id: 7, x: 0, age: 0.5 },
  ]);
  // With east up, what is in the south of the board is on the right.
  const board = { width: 100, height: 20 },
    turned = { bearing: Math.PI / 2, width: 0.5, height: 0.8 };
  shells[1] = 15;
  expect(fireworkBursts(shells, flights, board, turned)[0]!.x).toBeCloseTo(1);
});

it('places a carnival of many rides once, at its carousel', () => {
  const fixture = (kind: string, installation: string, at: number[], style?: string) =>
    ({ kind: 'season-installation', record: { kind, installation, at, style } }) as StreetFixture;
  const fixtures = [
    fixture('carnival', 'fair', [1, 1], 'booth'),
    fixture('carnival', 'fair', [2, 2], 'carousel'),
    fixture('carnival', 'fair', [3, 3], 'midway'),
    fixture('christmas-tree', 'tree', [4, 4]),
    fixture('light-string', 'lights', [5, 5]),
  ];
  expect(fixturePlaces(fixtures)).toEqual([
    { kind: 'carnival', lng: 2, lat: 2 },
    { kind: 'christmas-tree', lng: 4, lat: 4 },
  ]);
  expect(fixturePlaces(fixtures)).toBe(fixturePlaces(fixtures));
  // A tree without power plays nothing.
  const dark = { ...fixtures[3]!, out: true } as StreetFixture;
  expect(fixturePlaces([dark])).toEqual([]);
});
