import type { Grounds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { thereBy } from './grounds';

it('has no pond before the year it was dug, no landfill or hot springs before they opened, and road machines and loading yards only today', () => {
  const ring = [[0, 0], [1, 0, 0], [1, 1]] as [number, number][]; // prettier-ignore
  const ponds = [{ ring }, { ring, from: 2020 }, { ring, from: 2024 }];
  const grounds = { courses: [], ponds, landfills: [{ id: 'heap', from: 2019 }], depots: [{}], docks: [{}], springs: [{ id: 'warm', from: 2020 }] } as unknown as Grounds; // prettier-ignore
  const there = (era?: number) => {
    const { ponds, landfills, depots, docks, springs } = thereBy(grounds, era);
    return [ponds.length, landfills.length, depots.length, docks.length, springs.length];
  };
  const old = { courses: [], ponds: [], sites: [{ id: 'old', from: 2023, regrown: { from: 2026 } }] } as unknown as Grounds; // prettier-ignore
  const site = (era?: number) => thereBy(old, era).sites.map(({ regrown }) => !!regrown);
  expect([2022, 2025, 2026, undefined].map(site)).toEqual([[], [false], [true], [true]]);
  expect(there(2018)).toEqual([1, 0, 0, 0, 0]);
  expect(there(2020)).toEqual([2, 1, 0, 0, 1]);
  expect(there(undefined)).toEqual([3, 1, 1, 1, 1]);
  expect(thereBy({ courses: [], ponds: [] }).landfills).toEqual([]);
});

it('has a young forest as far as it had grown by then, and today as it was last seen', () => {
  const grounds = { courses: [], ponds: [], forests: [{ id: 'wood', dump: 2019, seen: 2026 }] } as unknown as Grounds; // prettier-ignore
  const seen = (era?: number) => thereBy(grounds, era).forests.map((forest) => forest.seen);
  expect([seen(2016), seen(2018), seen(2022), seen()]).toEqual([[2018], [2018], [2022], [2026]]);
});
