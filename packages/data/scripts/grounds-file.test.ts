import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { groundsFrom, isWorked } from '@atlas/shared';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.grounds.json', {
  eager: true,
  import: 'default',
});
const [file] = Object.values(generated);
type Pack = { life: { works: { depot: { at: [number, number] } } } };
const packs = import.meta.glob('../../content/cities/naga/city.json', {
  eager: true,
  import: 'default',
});
const [city] = Object.values(packs) as Pack[];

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

it('ships the yard of the road machines, with its gate where the city sends them from', () => {
  const [depot] = groundsFrom(file)!.depots!;
  const { lat, lng } = { lat: 111_000, lng: 108_000 };
  const apart = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => Math.hypot((ax! - bx!) * lng, (ay! - by!) * lat); // prettier-ignore
  const gate = city!.life.works.depot.at;
  for (const end of [depot!.in, depot!.out]) expect(apart(gate, end)).toBeLessThan(20);
  expect(apart(depot!.in, depot!.row.from)).toBeLessThan(40);
  expect(depot!.things[0]!.kind).toBe('gravel');
  expect(new Set(depot!.row.crafts)).toEqual(new Set([null, 'dumptruck', 'grader', 'roller', 'bulldozer'])); // prettier-ignore
});

it('ships the loading yards, each with its row of bays right by its gate', () => {
  const { docks = [] } = groundsFrom(file)!;
  expect(docks.map(({ craft }) => craft).sort()).toEqual(['container', 'truck', 'truck']);
  // Only a factory's own trucks are of one color, and are loaded.
  expect(docks.filter(({ loads }) => loads).map(({ paint }) => paint)).toEqual(['red']);
  const { lat, lng } = { lat: 111_000, lng: 108_000 };
  for (const { in: gate, row, bare, paved } of docks) {
    const off = [row.from, row.to].map((end) => Math.hypot((gate[0] - end[0]) * lng, (gate[1] - end[1]) * lat)); // prettier-ignore
    expect(Math.min(...off)).toBeLessThan(120);
    expect(!!bare).toBe(!paved);
  }
});

it('ships what stands at the factory and along the long roofs, none of it far from the rest', () => {
  const { works = [] } = groundsFrom(file)!;
  expect(works).toHaveLength(3);
  for (const { things, round, bare = [], parked } of works) {
    const [lng, lat] = things[0]!.at;
    for (const [x, y] of [
      ...things.flatMap(({ at, to }) => [at, ...(to ? [to] : [])]),
      ...round!,
      ...bare,
      ...parked.map(({ at }) => at),
    ])
      // prettier-ignore
      expect(Math.hypot((x - lng) * 108_000, (y - lat) * 111_000)).toBeLessThan(260);
    expect(things.some(({ kind, on }) => kind === 'fan' && on > 4)).toBe(true);
    expect(things.some(({ kind }) => kind === 'lamp')).toBe(true);
  }
});
