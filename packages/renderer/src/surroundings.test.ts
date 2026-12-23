import { expect, it } from 'vitest';
import { classId, classTally } from './classes';
import type { StreetFixture } from './life/fixtures';
import {
  classCover,
  classSides,
  density,
  fireworkBursts,
  fixturePlaces,
  soundingActs,
} from './surroundings';

it('shares the view out by class, empty cells included', () => {
  const ids = [classId('water_river'), classId('water_river'), classId('building'), 0];
  const texels = new Uint8Array(ids.flatMap((id) => [id, 0, 0, 255]));
  expect(classCover(classTally(texels))).toEqual({ water_river: 0.5, building: 0.25 });
});

it('says which side of the view a class is on', () => {
  const [river, house] = [classId('water_river'), classId('building')];
  const ids = [river, 0, house, house, river, 0, 0, house];
  const texels = new Uint8Array(ids.flatMap((id) => [id, 0, 0, 255]));
  const side = classSides(texels, 4);
  expect(side.water_river).toBe(-0.75);
  expect(side.building).toBeCloseTo(0.583);
  expect(side.park).toBeUndefined();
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

it('tells what a scene is showing, where, and for how long already', () => {
  const acts = [
    { kind: 'fire', at: [1, 2], radius: 30, to: 5 },
    {
      kind: 'boats',
      craft: 'banca',
      count: 1,
      path: [
        [3, 0],
        [4, 0],
        [5, 0],
      ],
      from: 4,
    },
    { kind: 'storm', strength: 1, toward: 90, from: 6 },
  ] as const;
  const at = (time: number) =>
    soundingActs({ of: { still: 0, acts }, time, everyday: false }, [9, 9], 5);
  expect(at(4.5)).toEqual([
    { kind: 'fire', lng: 1, lat: 2, time: 4.5 },
    { kind: 'boats', lng: 4, lat: 0, time: 0.5 },
  ]);
  // A storm is wherever one looks.
  expect(at(6).map(({ kind, lng }) => [kind, lng])).toEqual([
    ['boats', 4],
    ['storm', 9],
  ]);
});

it('hears of everyday life only what is drawn from so far up, each time it comes round', () => {
  const acts = [
    { kind: 'crowd', at: [1, 2], radius: 5, who: 'child', count: 3 },
    { kind: 'bells', at: [3, 4], from: 10, to: 14, again: 60 },
  ] as const;
  const kinds = (time: number, wide: number) =>
    soundingActs({ of: { still: 0, acts }, time, everyday: true }, [9, 9], wide).map(
      ({ kind, time: at }) => [kind, at],
    );
  expect(kinds(12, 2)).toEqual([
    ['crowd', 12],
    ['bells', 2],
  ]);
  expect(kinds(20, 2)).toEqual([['crowd', 20]]);
  expect(kinds(72, 2)[1]).toEqual(['bells', 2]);
  expect(kinds(72, 9)).toEqual([['bells', 2]]);
});
