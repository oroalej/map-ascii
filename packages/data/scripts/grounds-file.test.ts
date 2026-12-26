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

it('ships what stands at the factory, the long roofs and the pale yard, none of it far from the rest', () => {
  const { works = [] } = groundsFrom(file)!;
  expect(works).toHaveLength(4);
  for (const { things, round, bare = [], parked, haul } of works) {
    const [lng, lat] = things[0]!.at;
    const all = [...things.flatMap(({ at, to }) => [at, ...(to ? [to] : [])]), ...round!, ...bare, ...parked.map(({ at }) => at), ...(haul?.there ?? []), ...(haul?.home ?? [])]; // prettier-ignore
    for (const [x, y] of all)
      expect(Math.hypot((x - lng) * 108_000, (y - lat) * 111_000)).toBeLessThan(260);
    expect(things.some(({ kind }) => kind === 'lamp')).toBe(true);
  }
  // Where the dump truck drives there is gravel, and no heap or silo in its way.
  const { bare, things, haul } = works.find((one) => one.haul)!;
  const meters = ([lng, lat]: readonly number[]): [number, number] => [lng! * 108_000, lat! * 111_000]; // prettier-ignore
  for (const line of [haul!.there, haul!.home])
    for (let i = 1; i < line.length; i++)
      for (const t of [0, 0.5]) {
        const [a, b] = [meters(line[i - 1]!), meters(line[i]!)],
          [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        expect(inRing([x / 108_000, y / 111_000], bare!)).toBe(true);
        for (const { kind, at, long } of things)
          if (kind === 'heap' || kind === 'silo' || kind === 'bin') {
            const [u, v] = meters(at);
            expect(Math.hypot(x - u, y - v)).toBeGreaterThan(long / 2 + 1.2);
          }
      }
});
function inRing([x, y]: readonly [number, number], ring: readonly (readonly number[])[]) {
  let inside = false;
  for (const [i, [a, b]] of ring.entries()) {
    const [c, d] = ring.at(i - 1)!;
    if (b! > y !== d! > y && x < a! + ((y - b!) / (d! - b!)) * (c! - a!)) inside = !inside;
  }
  return inside;
}
