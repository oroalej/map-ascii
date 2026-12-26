import type { LaidGrounds } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';
import { isGrounds } from '@atlas/shared';
import { groundsOf } from './grounds';

const place = [123.2, 13.6] as [number, number];
const ring = [place, [123.21, 13.6], [123.21, 13.61], place] as [number, number][];
const pack = (of: Partial<LaidGrounds>) => ({ id: 'grounds/invented', title: 'Invented', status: 'draft', credit: 'Nobody', sources: [], ...of }) as unknown as LaidGrounds; // prettier-ignore

it('puts a garden and a young forest together as the map reads them', () => {
  const garden = {
    ...{ maze: { at: place, bearing_deg: 90, cells: [9, 7], cell_m: 4 }, path_m: 2, hours: [8, 17] }, // prettier-ignore
    ...{ paths: [[place, [123.21, 13.6]]], beds: [{ at: place, size_m: [6, 4], bearing_deg: 90 }] },
  } as unknown as LaidGrounds['garden'];
  const forest = {
    ...{ name: 'Wood', osm_id: 'osm:way/1', ring, bearing_deg: 180, rows_m: 5, trees_m: 4 },
    ...{ dump_until: 2019, planted: [{ by: 2020, share: 1 }], seen: 2026, gate: place },
  } as LaidGrounds['forest'];
  const all = groundsOf([pack({ garden }), pack({ forest })], []);
  expect(isGrounds(all)).toBe(true);
  // A bearing of 90 degrees is east, which is where the map's angles start; south is a quarter on.
  expect(all.gardens![0]).toMatchObject({ id: 'invented', maze: { way: 0 }, beds: [[...place, 3, 2, 0]] }); // prettier-ignore
  expect(all.gardens![0]!.play).toBeUndefined();
  expect(all.forests![0]).toMatchObject({ of: 'osm:way/1', planted: [[2020, 1]], dump: 2019 });
  expect(all.forests![0]!.way).toBeCloseTo(Math.PI / 2);
  expect(all.forests![0]!.ring).toHaveLength(3);
});
