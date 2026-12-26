import { expect, it } from 'vitest';
import { isGrounds, type Grounds } from './grounds';

const place = [123.2, 13.6] as [number, number];
const ring = [place, [123.21, 13.6], [123.21, 13.61]] as [number, number][];
const course = {
  ...{ id: 'one', outline: ring, wide: 30, bunkers: [], roofs: [], trees: [] },
  holes: [{ par: 4, line: [place, place], green: [...place, 9, 8, 0] }],
} as Grounds['courses'][number];

const field = { ring, way: 0, year: [[1, 'plowed'], [90, 'lush']], cattle: 4 } as const; // prettier-ignore
const open = (over = {}) => ({ courses: [], ponds: [], open: { fields: [{ ...field, ...over }], gullies: [{ line: [place, place], wide: 15 }], tracks: [] } }); // prettier-ignore

it('takes only grounds that are whole', () => {
  expect(isGrounds({ courses: [], ponds: [] })).toBe(true);
  expect(isGrounds({ courses: [course], ponds: [{ ring }, { ring, from: 2016 }] })).toBe(true);
  expect(isGrounds(open())).toBe(true);
  for (const wrong of [
    undefined,
    { ponds: [] },
    { courses: [{ ...course, holes: [] }], ponds: [] },
    { courses: [{ ...course, trees: [[1, 2]] }], ponds: [] },
    { courses: [{ ...course, range: { ring, mats: [place] } }], ponds: [] },
    { courses: [], ponds: [{ ring: ring.slice(1) }] },
    { courses: [], ponds: [{ ring, from: 'long ago' }] },
    open({ year: [] }),
    open({ year: [[1, 'purple']] }),
    open({ egrets: 'many' }),
    { ...open(), open: { fields: [], gullies: [{ line: [place], wide: 15 }], tracks: [] } },
  ])
    expect(isGrounds(wrong)).toBe(false);
});
