import type { Grounds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { thereBy } from './grounds';

it('has no pond before the year it was dug, no landfill before it opened, nor a site before it was cleared', () => {
  const ring = [[0, 0], [1, 0], [1, 1]] as [number, number][]; // prettier-ignore
  const ponds = [{ ring }, { ring, from: 2020 }, { ring, from: 2024 }];
  const grounds = { courses: [], ponds, landfills: [{ id: 'heap', from: 2019 }], sites: [{ id: 'site', from: 2024 }] } as unknown as Grounds; // prettier-ignore
  const there = (era?: number) => {
    const { ponds, landfills, sites } = thereBy(grounds, era);
    return [ponds.length, landfills.length, sites.length];
  };
  const old = { courses: [], ponds: [], sites: [{ id: 'old', regrown: { from: 2026 } }] } as unknown as Grounds; // prettier-ignore
  expect([2025, 2026].map((era) => !!thereBy(old, era).sites[0]!.regrown)).toEqual([false, true]);
  expect(there(2018)).toEqual([1, 0, 0]);
  expect(there(2020)).toEqual([2, 1, 0]);
  expect(there(undefined)).toEqual([3, 1, 1]);
  expect(thereBy({ courses: [], ponds: [] })).toMatchObject({ landfills: [], sites: [] });
});
