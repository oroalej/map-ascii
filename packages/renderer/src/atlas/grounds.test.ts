import type { Grounds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { thereBy } from './grounds';

it('has no pond before the year it was dug, and no landfill or hot springs before they opened', () => {
  const ring = [[0, 0], [1, 0], [1, 1]] as [number, number][]; // prettier-ignore
  const ponds = [{ ring }, { ring, from: 2020 }, { ring, from: 2024 }];
  const grounds = { courses: [], ponds, landfills: [{ id: 'heap', from: 2019 }], springs: [{ id: 'warm', from: 2020 }] } as unknown as Grounds; // prettier-ignore
  const there = (era?: number) => {
    const { ponds, landfills, springs } = thereBy(grounds, era);
    return [ponds.length, landfills.length, springs.length];
  };
  expect(there(2018)).toEqual([1, 0, 0]);
  expect(there(2020)).toEqual([2, 1, 1]);
  expect(there(undefined)).toEqual([3, 1, 1]);
  expect(thereBy({ courses: [], ponds: [] }).landfills).toEqual([]);
});
