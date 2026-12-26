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
const roads = import.meta.glob('../../content/cities/naga/grounds/panicuason-road-studs.json', {
  eager: true,
  import: 'default',
});
const [lit] = Object.values(roads) as { studs: { line: [number, number][]; length_m: number } }[];

it('ships the nine holes of the golf course and the ponds, in a small file', () => {
  const grounds = groundsFrom(file);
  if (!grounds) throw new Error('not grounds');
  expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(16 * 1024);
  const [course] = grounds.courses;
  // What its owner says of it (packages/content/cities/naga/grounds).
  expect(course!.holes.map(({ par }) => par)).toEqual([4, 3, 4, 5, 4, 3, 5, 4, 4]);
  expect(course!.trees.length).toBeGreaterThan(50);
  expect(course!.bunkers.length).toBeGreaterThan(9);
  expect(grounds.ponds.length).toBeGreaterThan(5);
});

it('ships the street that is rebuilt with what comes in from the sides and its room', () => {
  const grounds = groundsFrom(file)!;
  const [street] = grounds.streets!;
  expect(street!.wide).toBe(12);
  expect(street!.mouths.length).toBeGreaterThan(8);
  const many = Math.ceil(807 / street!.every);
  expect(street!.room.map((side) => side.length)).toEqual([many, many]);
  const paved = grounds.roads!.filter(({ paving }) => paving);
  expect(paved).toHaveLength(1);
  expect(paved[0]!.instead).toHaveLength(1);
});

it('ships the hot springs: hot pools and a cold one', () => {
  const [springs] = groundsFrom(file)!.springs!;
  const heats = springs!.pools.map(({ heat }) => heat);
  // Four warm ones of 25 to 39 °C and the cold water across the stream (the pack's sources).
  expect(heats.filter((heat) => heat > 26)).toHaveLength(4);
  expect([Math.min(...heats), Math.max(...heats)]).toEqual([25, 39]);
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

it('ships the road’s lights for as long as its pack says, inside the line that has the map fetch them', () => {
  const [studs] = groundsFrom(file)!.studs!;
  const apart = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => Math.hypot((ax! - bx!) * 108_190, (ay! - by!) * 111_195); // prettier-ignore
  const { line } = studs!;
  const long = line.slice(1).reduce((sum, spot, i) => sum + apart(line[i]!, spot), 0);
  expect(Math.abs(long - lit!.studs.length_m)).toBeLessThan(15);
  for (const i of [0, 1]) {
    // apps/web/lib/ground-boxes.ts rounds to 1e-4 degrees.
    const box = lit!.studs.line.map((spot) => spot[i]!);
    for (const spot of line) {
      expect(spot[i]).toBeGreaterThan(Math.min(...box) - 1e-4);
      expect(spot[i]).toBeLessThan(Math.max(...box) + 1e-4);
    }
  }
});
