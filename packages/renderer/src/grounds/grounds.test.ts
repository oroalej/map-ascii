import type { Grounds as Laid } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { WildScene } from '../wildlife/scene';
import { skyAnchor } from '../life/sky';
import { clamp } from '../math';
import { thereBy } from '../atlas/grounds';
import { Grounds } from './index';
import { around, insideOf, REACH, Sheet } from './sheet';

const M = 1 / 111_195;
const place = (east: number, south: number) => [123 + east * M, 13 - south * M] as [number, number];
const square = (east: number, south: number, side: number) =>
  [[0, 0], [side, 0], [side, side], [0, side]].map(([x, y]) => place(east + x!, south + y!)); // prettier-ignore
const laid = {
  courses: [],
  ponds: [],
  tilled: [{ ring: square(0, 0, 200), way: 0, worked: true, lies: 'plowed' }],
  open: {
    fields: [{ ring: square(700, 0, 90), way: 0, year: [[1, 'lush']] }],
    gullies: [],
    tracks: [],
  },
  landfills: [
    {
      id: 'heap',
      yard: square(400, 0, 90),
      heap: square(410, 40, 40),
      way: [place(420, 0), place(425, 20)],
      face: [place(410, 40), place(450, 40)],
      deep: 20,
      hours: [6, 18],
    },
  ],
  sites: [
    {
      id: 'site',
      ring: square(570, 0, 90),
      haul: [place(580, 45), place(650, 45)],
      push: place(655, 30),
      digs: [],
      buildings: [],
    },
  ],
} as unknown as Laid;
const grounds = () => new Grounds(skyAnchor([122.99, 12.99, 123.01, 13.01]), laid);
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false },
    bounds: [...place(-20, 220), ...place(220, -20)],
    ...over,
  }) as unknown as WildScene;

it('names what of the grounds is in view, from where they are drawn', () => {
  const all = grounds();
  const camera = (zoom: number) => ({ lng: 123, lat: 13, zoom, bearing: 0, pitch: 0 });
  const round = (east: number): [number, number, number, number] => [
    ...place(east, 100),
    ...place(east + 100, 0),
  ];
  expect(all.names(round(50), camera(18))).toEqual(['large-fields']);
  expect(all.names(round(420), camera(18))).toEqual(['landfill']);
  expect(all.names(round(565), camera(18))).toEqual(['building-ground']);
  expect(all.names(round(250), camera(18))).toEqual([]);
  expect(all.names(round(50), camera(14))).toEqual([]);
  // What stands among a plant's buildings is named too, though farms may lie around it.
  const plant = new Grounds(skyAnchor([122.99, 12.99, 123.01, 13.01]), {
    courses: [],
    ponds: [],
    works: [{ id: 'plant', things: [{ kind: 'silo', at: [...place(50, 50), 0], long: 3, wide: 3, high: 8, on: 0 }], parked: [], hours: [6, 18] }], // prettier-ignore
  });
  expect(plant.names(round(0), camera(18))).toEqual(['works']);
  expect(plant.taken.boxes).toEqual([]);
  // Open country shows from farther up than the rest.
  expect(all.names(round(720), camera(16.5))).toEqual(['open-country']);
  expect(all.names(round(50), camera(16.5))).toEqual([]);
  expect(all.taken.holds(place(720, 20))).toBe(true);
});

it('knows on a sheet how far every place is from the edge of a ring', () => {
  const ring = [[0, 0], [60, 10], [90, 70], [40, 40], [5, 80]] as const; // prettier-ignore
  const sheet = new Sheet(around(ring, 4), 1);
  sheet.ring(2, ring);
  for (let y = sheet.box[1] + 0.5; y < sheet.box[3]; y += 3)
    for (let x = sheet.box[0] + 0.5; x < sheet.box[2]; x += 3)
      expect(sheet.at(2, [x, y])).toBeCloseTo(clamp(insideOf(ring, x, y), -REACH, REACH), 0);
});

it('has a tractor’s driver wave to a click, and nobody once they rest', () => {
  const all = grounds();
  const tractors = (over?: Partial<WildScene>) =>
    all.update(scene(over)).filter(({ vehicle }) => vehicle === 'tractor');
  const [first] = tractors();
  expect(first).toMatchObject({ kind: 'vehicle', dusty: 0.7 });
  expect(first!.emoji).toBeUndefined();
  all.poke([first!.lng, first!.lat]);
  expect(tractors({ clock: 10.1 })[0]!.emoji).toMatchObject({ mood: 'wave', poke: true });
  expect(tractors({ clock: 14 })[0]!.emoji).toBeUndefined();
  const [rests] = tractors({ clock: 15, minutes: 1300 });
  expect(rests).toMatchObject({ parked: true });
  all.poke([rests!.lng, rests!.lat]);
  expect(tractors({ clock: 15.1, minutes: 1300 })[0]!.emoji).toBeUndefined();
});

it('has no farm on a road that is being built, which the legend names, and none before its year', () => {
  const road = { id: 'new', line: [place(0, 0), place(200, 0)], wide: 14, made: 'earth' as const, from: 2024 }; // prettier-ignore
  const roads = { courses: [], ponds: [], roads: [road] };
  expect(thereBy(roads).roads).toEqual([road]);
  expect(thereBy(roads, 2023).roads).toEqual([]);
  const all = new Grounds(skyAnchor([122.99, 12.99, 123.01, 13.01]), roads);
  const view: [number, number, number, number] = [...place(-50, 50), ...place(250, -50)];
  expect(all.names(view, { lng: 123, lat: 13, zoom: 18 })).toEqual(['closed-road']);
  expect(all.taken.holds(place(100, 5))).toBe(true);
  expect(all.taken.holds(place(100, 12))).toBe(false);
});
