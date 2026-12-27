import { expect, it } from 'vitest';
import {
  groundsFrom,
  isGrounds,
  type ClosedRoad,
  type RebuiltStreet,
  type Garden,
  type Grounds,
  type PowerLine,
  type PowerStation,
  type YoungForest,
} from './grounds';
import { cropDay } from './climate';
import { pack } from './packed';
import { OpenGround } from './schemas';

const place = [123.2, 13.6] as [number, number];
const ring = [place, [123.21, 13.6], [123.21, 13.61]] as [number, number][];
const course = {
  ...{ id: 'one', outline: ring, wide: 30, bunkers: [], roofs: [], trees: [] },
  holes: [{ par: 4, line: [place, place], green: [...place, 9, 8, 0] }],
} as Grounds['courses'][number];

const field = { ring, way: 0, year: [[1, 'plowed'], [90, 'lush']], cattle: 4 } as const; // prettier-ignore
const open = (over = {}) => ({ courses: [], ponds: [], open: { fields: [{ ...field, ...over }], gullies: [{ line: [place, place], wide: 15 }], tracks: [] } }); // prettier-ignore

it('takes only grounds that are whole', () => {
  expect(isGrounds({ courses: [], ponds: [] })).toBe(true);
  expect(isGrounds({ courses: [course], ponds: [{ ring }, { ring, from: 2016 }] })).toBe(true);
  expect(isGrounds(open())).toBe(true);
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
    open({ year: [] }),
    open({ year: [[1, 'purple']] }),
    open({ egrets: 'many' }),
    { ...open(), open: { fields: [], gullies: [{ line: [place], wide: 15 }], tracks: [] } },
  ])
    expect(isGrounds(wrong)).toBe(false);
});

it('takes only hot springs that are whole', () => {
  const springs = {
    ...{ id: 'warm', lawn: ring, decks: [ring], bridges: [[place, place]], hours: [7, 22] },
    pools: [{ ring, heat: 39, deep: 1.5, steps: place }],
    ...{ paths: [[place, place]], lamps: [place], trees: [[...place, 9, 6]] },
  };
  const taken = (more: object = {}) =>
    isGrounds({ courses: [], ponds: [], springs: [{ ...springs, ...more }] });
  expect(taken()).toBe(true);
  expect(taken({ from: 1990, lamps: [] })).toBe(true);
  for (const wrong of [
    { id: undefined },
    { lawn: ring.slice(1) },
    { pools: [{ ring, heat: 39, deep: 1.5 }] },
    { pools: undefined },
    { pools: [] },
    { paths: [] },
    { paths: [[place]] },
    { trees: [place] },
    { hours: [7] },
    { from: 'long ago' },
  ])
    expect(taken(wrong)).toBe(false);
});

it('takes only a yard of road machines that is whole', () => {
  const facing = [...place, 0];
  const yard = {
    ...{ id: 'yard', yard: ring, bare: ring, lane: 8, hours: [6, 18], heap: 0 },
    ...{ in: facing, out: facing, loads: facing, digger: facing },
    row: { from: place, to: place, crafts: ['grader', null, 'dumptruck'], way: 0 },
    stands: [{ craft: 'excavator', at: facing }],
    things: [{ kind: 'gravel', at: facing, long: 8, wide: 7 }],
  };
  const takes = (more: object) => isGrounds({ courses: [], ponds: [], depots: [{ ...yard, ...more }] }); // prettier-ignore
  expect(takes({})).toBe(true);
  for (const wrong of [
    { bare: undefined },
    { heap: 1 },
    { in: place },
    { row: { ...yard.row, crafts: ['grader', null] } },
    { row: { ...yard.row, crafts: ['tank', 'grader'] } },
    { things: [{ kind: 'gravel', at: facing }] },
    { stands: [{ craft: 'excavator' }] },
  ])
    expect(takes(wrong), JSON.stringify(wrong)).toBe(false);
});

it('takes only roads, stations and power lines that are whole', () => {
  const line = [place, [123.21, 13.6]] as [number, number][];
  const road: ClosedRoad = {
    id: 'new',
    line,
    wide: 14,
    made: 'concrete',
    from: 2021,
    shut: ['end'],
  };
  const power: PowerLine = { id: 'far', name: 'Far', kv: 230, towers: line, high: 40, wires: 6, tied: ['start'] }; // prettier-ignore
  const station: PowerStation = {
    ...{ id: 'yard', name: 'Yard', yard: ring, gravel: [ring], gates: [place], frames: [line] },
    ...{ buses: [line], banks: [ring], units: [[...place, 1]], high: 15 },
  };
  const street: RebuiltStreet = { id: 'osm:way/1', name: 'Avenue', line, wide: 12, days: [100, 200], mouths: [[40, -1, 3]], every: 24, room: [[1], [2]] }; // prettier-ignore
  const paved: ClosedRoad = { ...road, instead: ['osm:way/2'], paving: { since: 100, pace: 3 } };
  const whole = { courses: [], ponds: [], roads: [road, paved], stations: [station], lines: [power], streets: [street] }; // prettier-ignore
  expect(isGrounds(whole)).toBe(true);
  for (const wrong of [
    { ...whole, roads: [{ ...road, line: [place] }] },
    { ...whole, roads: [{ ...road, made: 'gold' }] },
    { ...whole, roads: [{ ...road, shut: ['middle'] }] },
    { ...whole, roads: [{ ...paved, paving: { since: 100, pace: 0 } }] },
    { ...whole, roads: [{ ...paved, instead: [2] }] },
    { ...whole, streets: [{ ...street, days: [200, 100] }] },
    { ...whole, streets: [{ ...street, mouths: [[40, 0, 3]] }] },
    { ...whole, streets: [{ ...street, room: [[1]] }] },
    { ...whole, stations: [{ ...station, yard: line }] },
    { ...whole, stations: [{ ...station, units: [place] }] },
    { ...whole, lines: [{ ...power, towers: [place] }] },
    { ...whole, lines: [{ ...power, high: undefined }] },
  ])
    expect(isGrounds(wrong)).toBe(false);
});

it('takes only gardens and young forests that are whole', () => {
  const garden: Garden = {
    ...{ id: 'park', maze: { at: place, way: 0, cells: [9, 7], pitch: 3 } },
    ...{ paths: [[place, [123.21, 13.6]]], wide: 2, beds: [[...place, 3, 2, 0]], hours: [8, 17] },
  };
  const forest: YoungForest = {
    ...{ id: 'wood', name: 'Wood', of: 'osm:way/1', ring, way: 1, apart: [5, 4] },
    ...{ dump: 2019, planted: [[2020, 1]], seen: 2026, gate: place },
  };
  const whole = { courses: [], ponds: [], gardens: [garden], forests: [forest] };
  expect(isGrounds(whole)).toBe(true);
  expect(isGrounds({ ...whole, gardens: [{ ...garden, play: [...place, 0] }] })).toBe(true);
  for (const wrong of [
    { ...whole, gardens: [{ ...garden, paths: [] }] },
    { ...whole, gardens: [{ ...garden, maze: { ...garden.maze, cells: [9, 6.5] } }] },
    { ...whole, gardens: [{ ...garden, play: place }] },
    { ...whole, forests: [{ ...forest, apart: [5, 0] }] },
    { ...whole, forests: [{ ...forest, seen: undefined }] },
    { ...whole, forests: [{ ...forest, planted: [2020] }] },
  ])
    expect(isGrounds(wrong)).toBe(false);
});

it('reads them packed or as they are, and nothing that is cut off', () => {
  const all = { ...open(), courses: [{ ...course, trees: [[123.265993, 13.64647, 11, 6.8], [123.265948, 13.646346, 12.4, 7.6]] }] }; // prettier-ignore
  const file = pack(all);
  expect(groundsFrom(JSON.parse(JSON.stringify(file)))).toEqual(all);
  expect(groundsFrom(all)).toEqual(all);
  for (const wrong of [
    undefined,
    { courses: [] },
    { ...file, lists: file.lists.slice(0, -4) },
    { ...file, lists: '' },
  ])
    // prettier-ignore
    expect(groundsFrom(wrong)).toBeUndefined();
});

it('takes only a year of a field, and a gully, that can be drawn', () => {
  const square = [[123.2, 13.6], [123.21, 13.6], [123.21, 13.61], [123.2, 13.6]]; // prettier-ignore
  const takes = (year: [string, string][], gully = 2) => {
    const fields = [
      { ring: square, bearing_deg: 0, year: year.map(([from, is]) => ({ from, is })) },
    ];
    const line = Array.from({ length: gully }, (_, i) => [123.2, 13.6 + i / 1000]);
    return OpenGround.safeParse({ fields, gullies: [{ line, wide_m: 15 }] }).success;
  };
  expect(['01-01', '02-28', '03-01', '12-31'].map(cropDay)).toEqual([1, 59, 60, 365]);
  expect(takes([['05-01', 'meadow']])).toBe(true);
  expect(takes([['05-01', 'corn'], ['08-01', 'tassels'], ['09-01', 'straw']])).toBe(true); // prettier-ignore
  // Over the new year, too.
  expect(takes([['01-05', 'tassels'], ['02-05', 'straw'], ['11-01', 'corn']])).toBe(true); // prettier-ignore
  expect(
    takes([
      ['05-01', 'crop'],
      ['08-01', 'tassels'],
    ]),
  ).toBe(false);
  expect(takes([['02-01', 'lush'], ['05-01', 'ripe'], ['12-01', 'lush']])).toBe(false); // prettier-ignore
  expect(
    takes([
      ['05-01', 'lush'],
      ['05-08', 'ripe'],
    ]),
  ).toBe(false);
  expect(
    takes([
      ['01-05', 'lush'],
      ['12-31', 'ripe'],
    ]),
  ).toBe(false);
  expect([8, 9].map((corners) => takes([['05-01', 'lush']], corners))).toEqual([true, false]);
});

it('takes only a loading yard that is whole', () => {
  const facing = [...place, 0];
  const yard = {
    ...{ id: 'yard', in: facing, out: facing, lane: 9, wall: 11, craft: 'container' },
    ...{ row: { from: place, to: place, bays: 4, way: 0 }, forklifts: 2, hours: [6, 20] },
  };
  const takes = (more: object) => isGrounds({ courses: [], ponds: [], docks: [{ ...yard, ...more }] }); // prettier-ignore
  for (const right of [{}, { bare: ring }, { paved: ring, craft: 'truck' }, { loads: true, paint: 'red' }]) expect(takes(right)).toBe(true); // prettier-ignore
  for (const wrong of [
    { in: place },
    { paved: ring.slice(1) },
    { craft: 'grader' },
    { loads: 'yes' },
    { paint: '#ff0000' },
    { row: { ...yard.row, bays: undefined } },
    { forklifts: 'two' },
    { hours: [6] },
  ])
    expect(takes(wrong), JSON.stringify(wrong)).toBe(false);
});

it('takes only a paved yard that has an outline', () => {
  const takes = (yard: unknown) => isGrounds({ courses: [], ponds: [], yards: [yard] });
  expect(takes({ id: 'terminal-1', ring })).toBe(true);
  for (const wrong of [
    { ring },
    { id: 'terminal-1' },
    { id: 'terminal-1', ring: ring.slice(1) },
    null,
  ])
    expect(takes(wrong), JSON.stringify(wrong)).toBe(false);
});

it('takes only works whose things are whole', () => {
  const at = [...place, 0];
  const fan = { kind: 'fan', at, long: 1, wide: 1, high: 1, on: 6 };
  const one = { id: 'barns', things: [fan], parked: [], hours: [6, 18] };
  const takes = (more: object) => isGrounds({ courses: [], ponds: [], works: [{ ...one, ...more }] }); // prettier-ignore
  for (const right of [
    {},
    { bare: ring, round: ring },
    { things: [{ ...fan, to: place, many: 4 }] },
    { parked: [{ craft: 'truck', at, paint: 'red' }] },
    { gravel: true, things: [{ ...fan, kind: 'belt', to: place }] },
    { haul: { digger: at, heap: place, there: ring, home: ring } },
  ])
    expect(takes(right), JSON.stringify(right)).toBe(true);
  for (const wrong of [
    { things: [{ ...fan, kind: 'crane' }] },
    { things: [{ ...fan, many: 4 }] },
    { things: [{ ...fan, to: place }] },
    { things: [{ ...fan, on: undefined }] },
    { things: [{ ...fan, kind: 'belt' }] },
    { things: [{ ...fan, kind: 'belt', to: place, many: 3 }] },
    { haul: { digger: at, heap: place, there: ring } },
    { things: undefined },
    { round: [place] },
    { parked: [{ craft: 'bus', at }] },
    { hours: [6] },
  ])
    expect(takes(wrong), JSON.stringify(wrong)).toBe(false);
});
