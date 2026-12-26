import { expect, it } from 'vitest';
import {
  isGrounds,
  type ClosedRoad,
  type Garden,
  type Grounds,
  type PowerLine,
  type PowerStation,
  type YoungForest,
} from './grounds';

const place = [123.2, 13.6] as [number, number];
const ring = [place, [123.21, 13.6], [123.21, 13.61]] as [number, number][];
const course = {
  ...{ id: 'one', outline: ring, wide: 30, bunkers: [], roofs: [], trees: [] },
  holes: [{ par: 4, line: [place, place], green: [...place, 9, 8, 0] }],
} as Grounds['courses'][number];

it('takes only grounds that are whole', () => {
  expect(isGrounds({ courses: [], ponds: [] })).toBe(true);
  expect(isGrounds({ courses: [course], ponds: [{ ring }, { ring, from: 2016 }] })).toBe(true);
  for (const wrong of [
    undefined,
    { ponds: [] },
    { courses: [{ ...course, holes: [] }], ponds: [] },
    { courses: [{ ...course, trees: [[1, 2]] }], ponds: [] },
    { courses: [{ ...course, range: { ring, mats: [place] } }], ponds: [] },
    { courses: [], ponds: [{ ring: ring.slice(1) }] },
    { courses: [], ponds: [{ ring, from: 'long ago' }] },
  ])
    expect(isGrounds(wrong)).toBe(false);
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
  const whole = { courses: [], ponds: [], roads: [road], stations: [station], lines: [power] };
  expect(isGrounds(whole)).toBe(true);
  for (const wrong of [
    { ...whole, roads: [{ ...road, line: [place] }] },
    { ...whole, roads: [{ ...road, made: 'gold' }] },
    { ...whole, roads: [{ ...road, shut: ['middle'] }] },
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
