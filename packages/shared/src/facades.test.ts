import { expect, it } from 'vitest';
import {
  facadeHeights,
  FACADE_SHOPS,
  FACADE_SIGN,
  MOST_FACADES,
  runtimeFacades,
  SIGN_LETTERS,
} from './facades';
import { City, Facade } from './schemas';

const facade = {
  building: 'osm:way/7',
  name: 'Example Church',
  color: '#c8553a',
  material: 'brick',
  style: 'church',
  sign: 'ST MARY',
  source: { title: 'Old churches', url: 'https://example.com/church', note: 'Red brick.' },
} as const;
const accepts = (over: object) => Facade.safeParse({ ...facade, ...over }).success;

it('takes the walls of a building that somebody described, and says who', () => {
  expect(accepts({})).toBe(true);
  expect(accepts({ source: undefined })).toBe(false);
  // A landmark that the map draws in the place of a mapped house has walls too.
  expect(accepts({ building: 'landmark/church' })).toBe(true);
  expect(accepts({ building: 'dish/laing' })).toBe(false);
  expect(accepts({ color: 'red' })).toBe(false);
  expect(accepts({ style: 'igloo' })).toBe(false);
  // Words the shader can write: capitals, with one space between.
  expect(accepts({ sign: 'A'.repeat(FACADE_SIGN) })).toBe(true);
  for (const sign of ['7-ELEVEN', "ST. JOHN'S", 'B&B 2']) {
    expect(accepts({ sign })).toBe(true);
    expect([...sign].every((letter) => SIGN_LETTERS.includes(letter))).toBe(true);
  }
  for (const sign of ['A'.repeat(FACADE_SIGN + 1), 'Mall', 'NO/2', ' MALL', 'SM  CITY', ''])
    expect(accepts({ sign })).toBe(false);
});

it('takes the shops of a ground floor that has some, and the ways that a building faces', () => {
  const shops = [{ sign: 'BDO', color: '#0000ff', ink: '#ffcc00', front: 'glass' }, {}];
  expect(accepts({ shops, faces: [90, 180] })).toBe(true);
  expect(accepts({ shops, ground: 'shops' })).toBe(true);
  expect(accepts({ shops, ground: 'arcade' })).toBe(false);
  expect(accepts({ shops: Array(FACADE_SHOPS + 1).fill({}) })).toBe(false);
  for (const faces of [[], [360], [-1], [0, 1, 2, 3, 4]]) expect(accepts({ faces })).toBe(false);
});

it('takes a building once, and no more of them than the shader looks up', () => {
  const { facades } = City.shape;
  const many = (of: number) =>
    Array.from({ length: of }, (_, i) => ({ ...facade, building: `osm:way/${i + 1}` }));
  expect(facades.safeParse(many(MOST_FACADES)).success).toBe(true);
  expect(facades.safeParse(many(MOST_FACADES + 1)).success).toBe(false);
  expect(facades.safeParse([facade, facade]).success).toBe(false);
});

it('ships only what the map draws', () => {
  const { name: _name, source: _source, ...drawn } = facade;
  expect(runtimeFacades([facade])).toEqual([drawn]);
  // The heights go apart, since the first tile already needs them.
  const low = { building: 'osm:way/7', height: 13 };
  expect(runtimeFacades([low])).toEqual([{ building: 'osm:way/7' }]);
  expect(facadeHeights([facade, { ...low, building: 'osm:way/8' }])).toEqual({ 'osm:way/8': 13 });
});
