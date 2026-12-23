import { expect, it } from 'vitest';
import { classId, classTally } from './classes';
import { classCover, fireworkBursts } from './surroundings';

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
