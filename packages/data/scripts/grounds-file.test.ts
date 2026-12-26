import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { groundsFrom } from '@atlas/shared';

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
  expect(docks.map(({ craft }) => craft).sort()).toEqual(['container', 'truck']);
  const { lat, lng } = { lat: 111_000, lng: 108_000 };
  for (const { in: gate, row, bare, paved } of docks) {
    const off = [row.from, row.to].map((end) => Math.hypot((gate[0] - end[0]) * lng, (gate[1] - end[1]) * lat)); // prettier-ignore
    expect(Math.min(...off)).toBeLessThan(120);
    expect(!!bare).toBe(!paved);
  }
});
