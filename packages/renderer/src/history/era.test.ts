import { pointInPolygon, type CityHistory, type SceneAct } from '@atlas/shared';
import { expect, it } from 'vitest';
import {
  buildTileGeometry,
  createIdRegistry,
  type TileFeatureLike,
  type TileLayerLike,
} from '../raster/geometry';
import { onSegment } from '../raster/road-lines';
import { ROAD_STRIDE, RoadShape } from '../raster/road-records';
import { EXTENT, signedArea, tileToLngLat, type TilePoint } from '../raster/tile-space';
import { centerOf, cutOut } from './clearings';
import { clipLine, clipRing, createEraTiles, cutLine } from './era';

const tile = { z: 16, x: 55_191, y: 30_270 };
const layer = (...properties: TileFeatureLike['properties'][]): TileLayerLike => ({
  extent: EXTENT,
  length: properties.length,
  feature: (i) => ({ type: 3, properties: properties[i]!, loadGeometry: () => [] }),
});
const propertiesIn = (layers: Readonly<Record<string, TileLayerLike>>) =>
  Object.values(layers).flatMap((l) =>
    Array.from({ length: l.length }, (_, i) => l.feature(i).properties),
  );
const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
const box = (x: number, y: number, size: number) => [
  at(x, y),
  at(x + size, y),
  at(x + size, y + size),
  at(x, y + size),
  at(x, y),
];
const history: CityHistory = {
  stops: [],
  moments: [],
  mapFrom: 2016,
  keep: ['water_area', 'water_river'],
  features: [
    {
      id: 'history/bend',
      class: 'water_river',
      name: 'River',
      start_year: 1500,
      end_year: 1834,
      approximate: true,
      replaces: ['way/2'],
      geometry: { type: 'LineString', coordinates: [at(0, 500), at(4000, 500)] },
    },
    {
      id: 'history/church',
      class: 'building_religious',
      name: 'Church',
      start_year: 1750,
      height: 12,
      geometry: { type: 'Polygon', coordinates: [box(1000, 1000, 200)] },
    },
  ],
  settlements: [
    {
      id: 'history/town',
      name: 'Town',
      start_year: 1573,
      end_year: 2016,
      houses: 20,
      ring: box(500, 700, 2000),
    },
  ],
  firstSeen: { '2018': ['way/8', 'way/9'] },
};
const present = {
  water: layer(
    { id: 'way/1', class: 'water_river' },
    { id: 'way/2', class: 'water_river' },
    { id: 'way/3', class: 'water_area', kind: 'leisure=swimming_pool' },
  ),
  buildings: layer(
    { id: 'way/7', class: 'building' },
    { id: 'way/8', class: 'building' },
    { id: 'site/part', class: 'building_part', detail_parent: 'way/9' },
  ),
};
const eras = createEraTiles(history);

it('tells a year before today’s map', () => {
  expect(eras.past(history.mapFrom - 1)).toBe(true);
  expect(eras.past(history.mapFrom)).toBe(false);
});
const ids = (year: number) => propertiesIn(eras.layers(present, tile, year, 16)).map((p) => p.id);

it('leaves out of the present-day map what was first seen later, with its parts', () => {
  expect(ids(2016)).toEqual(['way/1', 'way/2', 'way/3', 'way/7']);
  expect(ids(2018)).toHaveLength(6);
  // A building with a record of its opening waits for that year.
  const opening = { ...history.features[1]!, start_year: 2017, replaces: ['way/7'] };
  const opened = createEraTiles({ ...history, features: [opening] });
  const idsIn = (year: number) =>
    propertiesIn(opened.layers(present, tile, year, 16)).map((p) => p.id);
  expect(idsIn(2016)).not.toContain('way/7');
  expect(idsIn(2017)).toContain('way/7');
});

it('shows an older year from its own records, and of today only the water it keeps', () => {
  const old = ids(1600);
  expect(old).toContain('way/1');
  expect(old).toContain('history/bend');
  for (const gone of ['way/2', 'way/3', 'way/7', 'history/church']) expect(old).not.toContain(gone);
  // The river's present bed is back once nothing stands in for it.
  expect(ids(1840)).toEqual(expect.arrayContaining(['way/2', 'history/church']));
});

it('marks what is a guess, and names buildings and towns', () => {
  const shown = propertiesIn(eras.layers({}, tile, 1800, 16));
  const houses = shown.filter((p) => String(p.id).startsWith('history/town/'));
  expect(houses).toHaveLength(20);
  expect(houses.every((p) => p.past === 'guess' && p.class === 'building')).toBe(true);
  expect(shown.find((p) => p.id === 'history/church')).toMatchObject({
    past: 'known',
    past_label: true,
    name: 'Church',
  });
  expect(shown).toContainEqual({ id: 'history/town#name', class: 'place_label', name: 'Town' });
});

it('draws a building in ruins as pieces of its walls', () => {
  const church = { ...history.features[1]!, kind: 'building=ruins' };
  const ruined = createEraTiles({ ...history, features: [church], settlements: [] });
  const walls = ruined.layers({}, tile, 1800, 16).history_buildings!;
  expect(walls.length).toBeGreaterThan(4);
  const { properties } = walls.feature(0);
  expect(properties).toMatchObject({ id: church.id, name: 'Church', roof: 'broken' });
  // No grove grows over them.
  const geometry = { type: 'Polygon' as const, coordinates: [box(-3000, -3000, 11_000)] };
  const wide = { ...church, geometry };
  const country = createEraTiles({
    ...history,
    countryside: true,
    features: [wide],
    settlements: [],
  });
  const grown = propertiesIn(country.layers({}, tile, 1800, 16));
  expect(grown.filter((p) => p.class === 'trees' || p.class === 'grass')).toEqual([]);
});

it('grows the same groves in every tile they reach into, and none in a town', () => {
  const country = createEraTiles({ ...history, countryside: true });
  const groves = (x: number) =>
    propertiesIn(country.layers({}, { ...tile, x }, 1600, 16))
      .filter((p) => p.class === 'trees')
      .map((p) => p.id);
  const [west, east] = [groves(tile.x + 40), groves(tile.x + 41)];
  expect(west.length).toBeGreaterThan(3);
  expect(west.some((id) => east.includes(id))).toBe(true);
  const town = createEraTiles({
    ...history,
    countryside: true,
    settlements: [{ ...history.settlements[0]!, ring: box(-3000, -3000, 11_000) }],
  });
  const inTown = propertiesIn(town.layers({}, tile, 1600, 16));
  expect(inTown.filter((p) => p.class === 'trees' || p.class === 'grass')).toEqual([]);
});

it('grows no made-up tree where the scenes of a year play', () => {
  const open = { ...history, countryside: true, features: [], settlements: [] };
  const grown = (country: CityHistory, year: number) => {
    const layers = createEraTiles(country).layers({}, tile, year, 16);
    const all = Object.values(layers).flatMap((l) =>
      Array.from({ length: l.length }, (_, i) => l.feature(i)),
    );
    const of = (name: string) =>
      new Map(all.flatMap((f) => (f.properties.class === name ? [[f.properties.id, f.loadGeometry()]] : []))); // prettier-ignore
    return { groves: of('trees'), meadows: of('grass'), trees: of('tree') };
  };
  const before = grown(open, 1600);
  const [[felled, trunk], [passed, overflown]] = [...before.trees] as [
    [string, TilePoint[][]],
    [string, TilePoint[][]],
  ];
  const [grove, outline] = [...before.groves].find(([, [ring]]) =>
    ring!.every((p) => p.x > 0 && p.y > 0 && p.x < EXTENT && p.y < EXTENT),
  )!;
  const middle = centerOf(outline[0]!);
  const place = (p: TilePoint, dx = 0) => at(p.x + dx, p.y);
  const [square, tree, sky] = [place(middle), trunk[0]![0]!, overflown[0]![0]!];
  const crowd: SceneAct = { kind: 'crowd', who: 'friar', at: square, radius: 10, count: 9 };
  const scenery: SceneAct[] = [
    { kind: 'animals', of: 'egret', path: [place(sky, -90), place(sky, 90)], count: 5 },
    { kind: 'smoke', spots: [place(sky)] },
    { kind: 'lights', of: 'candles', at: square, radius: 900, count: 9, seconds: 1 },
  ];
  const walk: SceneAct = {
    kind: 'walk',
    who: 'friar',
    path: [place(tree, -90), place(tree, 90)],
    count: 4,
  };
  const about = { title: '', note: '', sources: [] };
  const storied: CityHistory = {
    ...open,
    stops: [
      { ...about, year: 1600, life: { still: 1, acts: [walk] } },
      { ...about, year: 1700 },
    ],
    moments: [
      {
        id: 'moment/fair',
        stop: 1600,
        when: '1600',
        title: '',
        text: '',
        at: square,
        zoom: 18,
        sources: [],
        scene: { still: 1, acts: [crowd, ...scenery] },
      },
    ],
  };
  const after = grown(storied, 1600);
  const area = (rings: readonly TilePoint[][]) =>
    rings.reduce((sum, ring) => sum + Math.abs(signedArea(ring)) / 2, 0);
  const covers = (rings: readonly TilePoint[][], { x, y }: TilePoint) =>
    rings.some((ring) => pointInPolygon([x, y], [ring.map((p) => [p.x, p.y] as const)]));
  // Under birds, smoke and light, trees stand as they did.
  expect(after.trees.has(felled)).toBe(false);
  expect(after.trees.get(passed)).toEqual(overflown);
  // The grove opens where the people are, and grows on all round them.
  const left = after.groves.get(grove)!;
  expect([covers(outline, middle), covers(left, middle)]).toEqual([true, false]);
  expect(area(left)).toBeLessThan(area(outline));
  expect(area(left)).toBeGreaterThan(area(outline) * 0.6);
  expect(after.groves.size).toBe(before.groves.size);
  expect(after.meadows).toEqual(before.meadows);
  // It lasts until the next stop.
  expect(grown(storied, 1650)).toEqual(after);
  expect(grown(storied, 1700)).toEqual(before);
});

it('cuts a clearing out of a grove', () => {
  const ring = [0, 1, 2, 3].map((i) => ({ x: i % 3 ? 100 : 0, y: i > 1 ? 100 : 0 }));
  const area = (clearing: Parameters<typeof cutOut>[1]) =>
    cutOut(ring, clearing).reduce((sum, piece) => sum + Math.abs(signedArea(piece)) / 2, 0);
  const middle = { x: 50, y: 50 };
  expect(area({ a: middle, b: middle, wide: 10 })).toBeCloseTo(100 ** 2 - 20 ** 2);
  // A path across it leaves both sides, and one beside it leaves it as it is.
  const across = { a: { x: -50, y: 50 }, b: { x: 150, y: 50 }, wide: 10 };
  expect(cutOut(ring, across)).toHaveLength(2);
  expect(area(across)).toBeCloseTo(100 * 80);
  expect(cutOut(ring, { a: { x: -50, y: -20 }, b: { x: 150, y: -20 }, wide: 10 })).toEqual([ring]);
  expect(cutOut(ring, { a: middle, b: middle, wide: 60 })).toEqual([]);
});

it("stands today's buildings and streets in for the old ones on ground the town had reached", () => {
  const square = (x: number, y: number) =>
    [0, 1, 2, 3, 0].map((i) => ({ x: x + (i % 3 ? 40 : 0), y: y + (i > 1 ? 40 : 0) }));
  const feature = (
    type: 2 | 3,
    properties: TileFeatureLike['properties'],
    line: { x: number; y: number }[],
  ): TileFeatureLike => ({ type, properties, loadGeometry: () => [line] });
  const house = (id: string, x: number, more = {}) =>
    feature(3, { id, class: 'building', height: 5, name: 'Shop', ...more }, square(x, 100));
  const features = [
    house('old', 1000),
    house('later', 3000),
    house('satellite', 1200),
    house('dated', 1400),
    house('part', 1100, { detail_parent: 'old' }),
    house('known', 3000, { start_year: 1960 }),
    feature(3, { id: 'grounds', class: 'building_school', start_year: 1960 }, square(3000, 900)),
    feature(2, { id: 'street', class: 'road_minor', name: 'Street' }, [
      { x: 0, y: 200 },
      { x: 4000, y: 200 },
    ]),
    feature(1 as 2, { id: 'barrio', class: 'place_label', subdivision_label: true }, square(0, 0)),
  ];
  const town = { extent: EXTENT, length: features.length, feature: (i: number) => features[i]! };
  const [west, north] = at(0, 0);
  const cell = at(2000, 0)[0] - west;
  const measured = createEraTiles({
    ...history,
    features: [{ ...history.features[1]!, start_year: 2009, replaces: ['dated'] }],
    settlements: [],
    // Two cells across: built-up by 1990, and by 2000.
    builtUp: { years: [1990, 2000], west, north, cell, rows: ['01', '01'] },
    subdivisionsFrom: 1990,
    firstSeen: { '2018': ['satellite'] },
  });
  const shown = (year: number) => measured.layers({ town }, tile, year, 16);
  const idsIn = (year: number) => propertiesIn(shown(year)).map((p) => p.id);
  // Grounds stay out: their date is that of a school, not of the place.
  expect(idsIn(1980)).toEqual(['known']);
  expect(idsIn(1990)).toEqual(['known', 'barrio', 'street', 'old']);
  expect(idsIn(2000)).toEqual(['known', 'barrio', 'street', 'old', 'later']);
  expect(propertiesIn(shown(1990)).at(-1)).toEqual({
    id: 'old',
    class: 'building',
    height: 5,
    past: 'guess',
  });
  const street = shown(1990).history_streets!.feature(0);
  expect(street.properties.name).toBeUndefined();
  expect(street.loadGeometry()[0]!.at(-1)!.x).toBeCloseTo(2000, -2);

  // A town seen from above does the same inside its outline.
  const seen = createEraTiles({
    ...history,
    features: [],
    settlements: [{ ...history.settlements[0]!, houses: 'today', ring: box(900, 0, 1000) }],
  });
  const inside = propertiesIn(seen.layers({ town }, tile, 1976, 16)).map((p) => p.id);
  expect(inside).toEqual(['known', 'street', 'old', 'satellite', 'dated', 'history/town#name']);
});

it('draws the streets of a past year whole, along the curves of their bends', () => {
  const [west, north] = at(0, 0);
  const cell = at(2000, 0)[0] - west;
  const road = (id: string, line: [number, number][], width?: number) => ({
    ...{ id, class: 'road_mid' as const, start_year: 1954, width },
    geometry: { type: 'LineString' as const, coordinates: line.map(([x, y]) => at(x, y)) },
  });
  const corner: [number, number][] = [
    [300, 1500],
    [1500, 1500],
    [1500, 2700],
  ];
  const street: TileFeatureLike = {
    type: 2,
    properties: { id: 'street', class: 'road_minor', width: 6 },
    // It bends 43 units before the ground the town had reached by 1990 ends.
    loadGeometry: () => [
      [
        { x: 1957, y: 700 },
        { x: 1957, y: 300 },
        { x: 3900, y: 300 },
      ],
    ],
  };
  const measured = createEraTiles({
    ...{ ...history, settlements: [] },
    features: [road('history/avenue', corner), road('history/side', [corner[1]!, [2500, 900]], 5)],
    builtUp: { years: [1990, 2000], west, north, cell, rows: ['01'] },
  });
  const town = { extent: EXTENT, length: 1, feature: () => street };
  const drawn = (year: number) => {
    const { roads } = buildTileGeometry(
      measured.layers({ town }, tile, year, 16),
      createIdRegistry(),
      tile,
      16,
    );
    const { records, unitMeters } = roads!;
    expect(records.every(Number.isFinite)).toBe(true);
    const all = Array.from({ length: records.length / ROAD_STRIDE }, (_, i) =>
      records.slice(i * ROAD_STRIDE, (i + 1) * ROAD_STRIDE),
    ).filter((r) => (r[6]! & 7) === RoadShape.carriageway);
    /** How far a place is from the middle of a street, m, and how wide that is. */
    return (x: number, y: number) =>
      all
        .map(([ax, ay, bx, by, half]) => ({
          off: onSegment({ x, y }, { x: ax!, y: ay! }, { x: bx!, y: by! }).off * unitMeters,
          half: half!,
        }))
        .reduce((a, b) => (b.off < a.off ? b : a));
  };
  // The pack gives the avenue no width: it is as wide as the pipeline makes such a street.
  const before = drawn(1960);
  for (const [x, y] of [...corner, [900, 1500], [2000, 1200]] as const)
    expect(before(x, y).off).toBeLessThan(0.1);
  expect(before(900, 1500).half).toBe(5);
  expect(before(2000, 1200).half).toBe(2.5);
  expect(before(1957, 500).off).toBeGreaterThan(50);
  // By 1990 the town has its street as far as it reached, and by 2000 the whole bend, rounded.
  const [first, later] = [drawn(1990), drawn(2000)];
  expect(first(1957, 500).off).toBeLessThan(0.1);
  expect(first(3000, 300).off).toBeGreaterThan(50);
  expect(later(3000, 300).off).toBeLessThan(0.1);
  expect(later(1957, 300).off).toBeGreaterThan(3);
  expect(later(1957, 300).off).toBeLessThan(4);
});

it('cuts a line to the ground it may cross', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  expect(cutLine(line, 10, () => true)).toEqual([line]);
  expect(cutLine(line, 10, () => false)).toEqual([]);
  expect(cutLine(line, 10, (p) => p.x < 30 || p.y > 50)).toEqual([
    [line[0], { x: 30, y: 0 }],
    [{ x: 100, y: 50 }, line[2]],
  ]);
});

it('cuts shapes to the tile and a margin', () => {
  const ring = clipRing([
    { x: -9000, y: 100 },
    { x: 9000, y: 100 },
    { x: 9000, y: 200 },
    { x: -9000, y: 200 },
    { x: -9000, y: 100 },
  ]);
  expect(Math.min(...ring.map((p) => p.x))).toBe(-96);
  expect(Math.max(...ring.map((p) => p.x))).toBe(EXTENT + 96);
  expect(ring[0]).toEqual(ring.at(-1));
  expect(clipRing(ring.map((p) => ({ x: p.x + 9000, y: p.y })))).toEqual([]);
  // Out of the tile and back in: two pieces.
  const line = [
    [100, 100],
    [100, 9000],
    [900, 9000],
    [900, 100],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  expect(clipLine(line)).toEqual([line.slice(0, 2), line.slice(2)]);
});
