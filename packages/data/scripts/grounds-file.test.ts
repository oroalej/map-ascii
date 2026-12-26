import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { groundsFrom, isWorked } from '@atlas/shared';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.grounds.json', {
  eager: true,
  import: 'default',
});
const [file] = Object.values(generated);

it('ships the nine holes of the golf course and the ponds, in a small file', () => {
  const grounds = groundsFrom(file);
  if (!grounds) throw new Error('not grounds');
  expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(8 * 1024);
  const [course] = grounds.courses;
  // What its owner says of it (packages/content/cities/naga/grounds).
  expect(course!.holes.map(({ par }) => par)).toEqual([4, 3, 4, 5, 4, 3, 5, 4, 4]);
  expect(course!.trees.length).toBeGreaterThan(50);
  expect(course!.bunkers.length).toBeGreaterThan(9);
  expect(grounds.ponds.length).toBeGreaterThan(5);
});

it('has the ground where somebody builds, and says when each building was begun', () => {
  const { sites = [] } = groundsFrom(file)!;
  expect(sites.map(({ id }) => id).sort()).toEqual(['almeda-highway-ground', 'panganiban-housing']);
  // At the housing site nobody works: no picture shows a building there, and grass is back on it.
  expect(sites.filter(isWorked).map(({ id }) => id)).toEqual(['almeda-highway-ground']);
  expect(sites.find(({ regrown }) => regrown)).toMatchObject({ id: 'panganiban-housing', from: 2023, regrown: { from: 2026 } }); // prettier-ignore
  for (const { buildings, haul, trucks, hours, from } of sites.filter(isWorked)) {
    expect(buildings.length).toBeGreaterThan(1);
    for (const { began, days } of buildings) {
      expect(new Date(began * 86_400_000).getUTCFullYear()).toBe(2026);
      expect(days).toBeGreaterThan(100);
    }
    expect(haul.length).toBeGreaterThan(2);
    expect(trucks).toBeGreaterThan(1);
    expect(hours).toEqual([7, 17]);
    expect(from).toBeGreaterThan(2022);
  }
});

it('ships the yards of the road machines and of the trucks that mend power lines', () => {
  const depots = groundsFrom(file)!.depots!;
  const { lat, lng } = { lat: 111_000, lng: 108_000 };
  const apart = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => Math.hypot((ax! - bx!) * lng, (ay! - by!) * lat); // prettier-ignore
  const roads = depots.find(({ serves }) => !serves)!,
    power = depots.find(({ serves }) => serves === 'power')!;
  expect(depots).toHaveLength(2);
  for (const { in: enters, out } of depots) expect(apart(enters, out)).toBeLessThan(40);
  expect(apart(roads.in, roads.row.from)).toBeLessThan(40);
  expect(roads.things[0]!.kind).toBe('gravel');
  expect(new Set(roads.row.crafts)).toEqual(new Set([null, 'dumptruck', 'grader', 'roller', 'bulldozer'])); // prettier-ignore
  expect(new Set(power.row.crafts)).toEqual(new Set([null, 'linetruck']));
  expect(new Set(power.things.map(({ kind }) => kind))).toEqual(new Set(['reels', 'poles', 'transformers', 'hut', 'floodlight'])); // prettier-ignore
});
