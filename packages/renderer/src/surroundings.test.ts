import { expect, it } from 'vitest';
import { classId, classTally } from './classes';
import type { StreetFixture } from './life/fixtures';
import { tileToLngLat } from './raster/tile-space';
import {
  classCover,
  classesNearby,
  density,
  fireworkBursts,
  fixturePlaces,
  groundUnder,
  groupsInView,
  housesAround,
  soundingActs,
  tallAround,
  wallsBetween,
} from './surroundings';

it('shares the view out by class, empty cells included', () => {
  const ids = [classId('water_river'), classId('water_river'), classId('building'), 0];
  const texels = new Uint8Array(ids.flatMap((id) => [id, 0, 0, 255]));
  expect(classCover(classTally(texels))).toEqual({ water_river: 0.5, building: 0.25 });
});

it('says what lies around the middle of the view, the nearer the more, and on which side', () => {
  const [river, house, tree] = [classId('water_river'), classId('building'), classId('trees')];
  const read = (rows: number[][]) => new Uint8Array(rows.flat().flatMap((id) => [id, 0, 0, 255]));
  const rows = [
    [river, 0, 0, 0, tree],
    [river, 0, house, house, tree],
    [river, 0, 0, 0, tree],
  ];
  const near = classesNearby(read(rows), 5, { w: 50, h: 50 });
  expect(near.building!.share).toBeGreaterThan(5 * near.trees!.share);
  expect(near.building!.side).toBeGreaterThan(0);
  expect(near.trees!.side).toBeCloseTo(1);
  expect(near.water_river!.side).toBeCloseTo(-1);
  expect(near.park).toBeUndefined();
  // From farther up the same cells are out of earshot.
  const far = classesNearby(read(rows), 5, { w: 130, h: 130 });
  expect(Object.keys(far)).toEqual(['building']);
});

it('finds the ground under a crown, and the street a sidewalk runs along', () => {
  const [crown, lawn, path, road] = (['tree_crown', 'grass', 'path', 'road_minor'] as const).map(
    classId,
  ) as [number, number, number, number];
  const rows = [
    [lawn, crown, crown, 0, path, road],
    [lawn, lawn, crown, 0, path, road],
    [lawn, crown, crown, 0, path, road],
  ];
  const texels = new Uint8Array(rows.flat().flatMap((id) => [id, 0, 0, 255]));
  const under = (at: [number, number], size = 2) =>
    groundUnder(texels, 6, { w: size, h: size }, at);
  expect(under([0.5, 1.5])).toEqual({ cls: 'grass', street: false });
  expect(under([1.9, 0.1])).toEqual({ cls: 'grass', street: false });
  expect(under([4.5, 1.5])).toEqual({ cls: 'path', street: true });
  expect(under([3.5, 1.5])).toEqual({ cls: undefined, street: true });
  // Nothing but leaves for meters around.
  expect(under([2.5, 1.5], 5)).toEqual({ cls: 'tree_crown', street: false });
  expect(under([6.2, 1])).toBeUndefined();
  expect(under([-0.2, 1])).toBeUndefined();
});

it('counts the places in view per square kilometer', () => {
  const view = [0, 0, 0.01, 0.01] as const;
  const inside = { lng: 0.005, lat: 0.005 };
  expect(density([...view], [inside, inside, { lng: 0.02, lat: 0.005 }])).toBeCloseTo(1.617, 2);
  expect(density([...view], [])).toBe(0);
});

it('reports the shells that have broken, not the ones still climbing', () => {
  const shells = new Float32Array([50, 10, 7, 5, 25, 10, 8, 5, 0, 0, 0, 0]);
  const flights = new Float32Array([1.5, 1, 0.5, 1, 0, 0]);
  expect(fireworkBursts(shells, flights, 100, 80)).toEqual([{ id: 7, x: 0, y: -0.75, age: 0.5 }]);
});

it('places a carnival of many rides once, at its carousel', () => {
  const fixture = (kind: string, installation: string, at: number[], style?: string) =>
    ({ kind: 'season-installation', record: { kind, installation, at, style } }) as StreetFixture;
  const fixtures = [
    fixture('carnival', 'fair', [1, 1], 'booth'),
    fixture('carnival', 'fair', [2, 2], 'carousel'),
    fixture('carnival', 'fair', [3, 3], 'midway'),
    fixture('christmas-tree', 'tree', [4, 4]),
    fixture('light-string', 'lights', [5, 5]),
  ];
  const always = () => true;
  expect(fixturePlaces(fixtures, always)).toEqual([
    { kind: 'carnival', lng: 2, lat: 2 },
    { kind: 'christmas-tree', lng: 4, lat: 4 },
  ]);
  // What is shut at this hour is silent.
  expect(fixturePlaces(fixtures, (id) => id === 'tree')).toMatchObject([
    { kind: 'christmas-tree' },
  ]);
  // A tree without power plays nothing.
  const dark = { ...fixtures[3]!, out: true } as StreetFixture;
  expect(fixturePlaces([dark], always)).toEqual([]);
});

it('tells what a scene is showing, where, and for how long already', () => {
  const acts = [
    { kind: 'fire', at: [1, 2], radius: 30, to: 5 },
    {
      kind: 'boats',
      craft: 'banca',
      count: 1,
      path: [
        [3, 0],
        [4, 0],
        [5, 0],
      ],
      from: 4,
    },
    { kind: 'storm', winds: [{ from: 0, toward: 90, strength: 1 }], from: 6 },
  ] as const;
  const at = (time: number) =>
    soundingActs({ of: { still: 0, acts }, time, everyday: false }, [9, 9], 5);
  expect(at(4.5)).toEqual([
    { kind: 'fire', lng: 1, lat: 2, time: 4.5 },
    { kind: 'boats', lng: 4, lat: 0, time: 0.5 },
  ]);
  // A storm is wherever one looks.
  expect(at(6).map(({ kind, lng }) => [kind, lng])).toEqual([
    ['boats', 4],
    ['storm', 9],
  ]);
});

it('hears of everyday life only what is drawn from so far up, each time it comes round', () => {
  const acts = [
    { kind: 'crowd', at: [1, 2], radius: 5, who: 'child', count: 3 },
    { kind: 'boats', path: [[3, 0], [4, 0]], craft: 'banca', count: 1, from: 10, to: 14, again: 60 }, // prettier-ignore
  ] as const;
  const kinds = (time: number, wide: number) =>
    soundingActs({ of: { still: 0, acts }, time, everyday: true }, [9, 9], wide).map(
      ({ kind, time: at }) => [kind, at],
    );
  expect(kinds(12, 2)).toEqual([
    ['crowd', 12],
    ['boats', 2],
  ]);
  expect(kinds(20, 2)).toEqual([['crowd', 20]]);
  expect(kinds(72, 2)[1]).toEqual(['boats', 2]);
  expect(kinds(72, 9)).toEqual([['boats', 2]]);
});

it('tells the legend who of an old year is on screen, and nobody of a story', () => {
  const acts = [
    { kind: 'boats', path: [[0, 0], [1, 1], [2, 2]], craft: 'banca', count: 2 }, // prettier-ignore
    { kind: 'animals', of: 'dog', at: [1, 1], radius: 5, count: 1 },
    { kind: 'animals', of: 'pig', at: [1, 1], radius: 5, count: 1 },
    { kind: 'strollers', path: [[8, 8], [9, 9]], who: ['villager'], count: 2 }, // prettier-ignore
  ] as const;
  const seen = (everyday: boolean, wide: number, bounds: [number, number, number, number]) =>
    groupsInView({ of: { still: 0, acts }, time: 1, everyday }, bounds, wide);
  expect(seen(true, 1, [0, 0, 5, 5])).toEqual(['boats', 'pets']);
  expect(seen(true, 1, [5, 5, 10, 10])).toEqual(['people']);
  // From high up only the boats are drawn.
  expect(seen(true, 9, [0, 0, 10, 10])).toEqual(['boats']);
  expect(seen(false, 1, [0, 0, 10, 10])).toEqual([]);
});

it('measures the buildings between the middle and a place, but not the ones either stands in', () => {
  const house = classId('building');
  const row = (cells: string) => [...cells].map((c) => (c === '#' ? house : 0));
  const walls = (cells: string, to: number) =>
    wallsBetween(
      new Uint8Array(row(cells).flatMap((id) => [id, 0, 0, 255])),
      cells.length,
      { w: 5, h: 9 },
      [to + 0.5, 0.5],
    );
  //            0123456789
  expect(walls('...........', 10)).toBe(0);
  expect(walls('.......##..', 10)).toBeCloseTo(10, 0);
  expect(walls('.......##..', 6)).toBe(0);
  expect(walls('.........##', 10)).toBe(0);
  expect(walls('....###....', 10)).toBe(0);
  expect(walls('.#.#.......', 0)).toBeCloseTo(10, 0);
  // Right here, and past the edge of what was read.
  expect(walls('...........', 5)).toBe(0);
  expect(walls('.......##..', 40)).toBeGreaterThan(5);
});

it('tells the tall buildings around from the low ones and the far ones', () => {
  const tile = { z: 15, x: 27594, y: 15131 };
  const [lng, lat] = tileToLngLat(tile, { x: 2048, y: 2048 });
  const at = (height: number, x: number, n = 1) => ({
    tile,
    life: {
      roofs: {
        items: Array.from({ length: n }, (_, i) => ({
          id: `${height}/${x}/${i}`,
          anchor: { x, y: 2048 },
          height,
        })),
      },
    },
  });
  expect(tallAround([at(6, 2048, 50)], lng, lat)).toBe(0);
  expect(tallAround([at(18, 2048 + 1000, 50)], lng, lat)).toBe(0);
  expect(tallAround([at(15, 2100, 1)], lng, lat)).toBeGreaterThan(0.2);
  expect(tallAround([at(15, 2100, 8)], lng, lat)).toBe(1);
  // A building in two tiles is one.
  expect(tallAround([at(15, 2100), at(15, 2100)], lng, lat)).toBe(
    tallAround([at(15, 2100)], lng, lat),
  );
});

it('counts the buildings close by, each once', () => {
  const tile = { z: 15, x: 27594, y: 15131 };
  const [lng, lat] = tileToLngLat(tile, { x: 2048, y: 2048 });
  // A step of the tile's grid is about 0.3 m here.
  const at = (...east: number[]) => ({
    tile,
    life: {
      roofs: { items: east.map((x) => ({ id: `${x}`, anchor: { x: 2048 + x, y: 2048 } })) },
    },
  });
  expect(housesAround([at(0, 100, 200, 800, 2000)], lng, lat)).toEqual({ near: 3, wide: 4 });
  expect(housesAround([at(0, 100), at(100)], lng, lat)).toEqual({ near: 2, wide: 2 });
  expect(housesAround([{ tile, life: {} }], lng, lat)).toEqual({ near: 0, wide: 0 });
});
