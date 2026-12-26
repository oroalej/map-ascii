import { expect, it } from 'vitest';
import { isGrounds, type Grounds } from './grounds';

const place = [123.2, 13.6] as [number, number];
const ring = [place, [123.21, 13.6], [123.21, 13.61]] as [number, number][];
const course = {
  ...{ id: 'one', outline: ring, wide: 30, bunkers: [], roofs: [], trees: [] },
  holes: [{ par: 4, line: [place, place], green: [...place, 9, 8, 0] }],
} as Grounds['courses'][number];

it('takes only grounds that are whole', () => {
  expect(isGrounds({ courses: [], ponds: [] })).toBe(true);
  expect(isGrounds({ courses: [course], ponds: [{ ring }, { ring, from: 2016 }] })).toBe(true);
  for (const wrong of [
    undefined,
    { ponds: [] },
    { courses: [{ ...course, holes: [] }], ponds: [] },
    { courses: [{ ...course, trees: [[1, 2]] }], ponds: [] },
    { courses: [{ ...course, range: { ring, mats: [place] } }], ponds: [] },
    { courses: [], ponds: [{ ring: ring.slice(1) }] },
    { courses: [], ponds: [{ ring, from: 'long ago' }] },
  ])
    expect(isGrounds(wrong)).toBe(false);
});

it('takes only hot springs that are whole', () => {
  const springs = {
    ...{ id: 'warm', lawn: ring, decks: [ring], bridges: [[place, place]], hours: [7, 22] },
    pools: [{ ring, heat: 39, deep: 1.5, steps: place }],
    ...{ paths: [[place, place]], lamps: [place], trees: [[...place, 9, 6]] },
  };
  const taken = (more: object = {}) =>
    isGrounds({ courses: [], ponds: [], springs: [{ ...springs, ...more }] });
  expect(taken()).toBe(true);
  expect(taken({ from: 1990, lamps: [] })).toBe(true);
  for (const wrong of [
    { id: undefined },
    { lawn: ring.slice(1) },
    { pools: [{ ring, heat: 39, deep: 1.5 }] },
    { pools: undefined },
    { pools: [] },
    { paths: [] },
    { paths: [[place]] },
    { trees: [place] },
    { hours: [7] },
    { from: 'long ago' },
  ])
    expect(taken(wrong)).toBe(false);
});
