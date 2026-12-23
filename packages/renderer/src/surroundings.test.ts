import { expect, it } from 'vitest';
import { classId, classTally } from './classes';
import type { StreetFixture } from './life/fixtures';
import { classCover, fireworkBursts, fixturePlaces } from './surroundings';

it('shares the view out by class, empty cells included', () => {
  const ids = [classId('water_river'), classId('water_river'), classId('building'), 0];
  const texels = new Uint8Array(ids.flatMap((id) => [id, 0, 0, 255]));
  expect(classCover(classTally(texels))).toEqual({ water_river: 0.5, building: 0.25 });
});

it('reports the shells that have broken, not the ones still climbing', () => {
  const shells = new Float32Array([50, 10, 7, 5, 25, 10, 8, 5, 0, 0, 0, 0]);
  const flights = new Float32Array([1.5, 1, 0.5, 1, 0, 0]);
  expect(fireworkBursts(shells, flights, 100)).toEqual([{ id: 7, x: 0, age: 0.5 }]);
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
});
