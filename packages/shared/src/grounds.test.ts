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
  const site = { id: 'site', ring, from: 2023, regrown: { from: 2026, bare: [ring], hollows: [] } };
  const work = { haul: [place, place], push: place, trucks: 2, digs: [], buildings: [], hours: [7, 17] }; // prettier-ignore
  expect(isGrounds({ courses: [], ponds: [], sites: [site, { ...site, ...work }] })).toBe(true);
  for (const wrong of [
    { courses: [], ponds: [], sites: [{ ...site, regrown: { from: 2026, bare: [ring] } }] },
    { courses: [], ponds: [], sites: [{ ...site, ...work, push: undefined }] },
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
