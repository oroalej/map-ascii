import type { Grounds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { COURSE, FOREST, GARDEN, GROUNDS, SPRINGS } from '../grounds/testing';
import { HERE, placeAt } from '../wildlife/frog-testing';
import type { TileFeatureLike } from './geometry';
import { fenced, GroundKind, GROUNDS as LAYER, mayHold, withGrounds } from './grounds';
import { EXTENT, lngLatToTile } from './tile-space';

const at = (z: number, [lng, lat]: readonly [number, number] = HERE) => {
  const world = lngLatToTile({ z: 0, x: 0, y: 0 }, 180, 0).x;
  const { x, y } = lngLatToTile({ z: 0, x: 0, y: 0 }, lng, lat);
  return { z, x: Math.floor((x / world) * 2 ** z), y: Math.floor((y / world) * 2 ** z) };
};
const tile = at(12);
const put = (x: number, y: number) => lngLatToTile(tile, ...placeAt(x, y));
const layer = (...features: TileFeatureLike[]) => ({ extent: EXTENT, length: features.length, feature: (i: number) => features[i]! }); // prettier-ignore
const field = (x: number, y: number): TileFeatureLike => ({
  ...{ type: 3, properties: { class: 'farmland' } },
  loadGeometry: () => [[put(x, y), put(x + 40, y), put(x + 40, y + 40), put(x, y + 40), put(x, y)]],
});
const path = (x: number, y: number): TileFeatureLike => ({
  ...{ type: 2, properties: { class: 'path', kind: 'highway=path' } },
  loadGeometry: () => [[put(x, y), put(x, y - 20), put(x, y - 40)]],
});
const all = (of: ReturnType<typeof layer> | undefined) => Array.from({ length: of?.length ?? 0 }, (_, i) => of!.feature(i)); // prettier-ignore

it('adds the course and the ponds to the tiles they lie in, under all that is mapped', () => {
  const now = withGrounds({ roads: layer() }, GROUNDS, tile) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
  expect(Object.keys(now)).toEqual([LAYER, 'roads']);
  expect(all(now[LAYER]).map(({ properties }) => properties.kind)).toEqual([GroundKind.golf, GroundKind.pond]); // prettier-ignore
  const elsewhere = { roads: layer() };
  expect(withGrounds(elsewhere, GROUNDS, at(14, [122, 12]))).toBe(elsewhere);
});

it('takes made-up fields off the course, and its paths for those of the carts', () => {
  const layers = { land: layer(field(0, -100), field(600, -100)), ways: layer(path(20, 0), path(600, 0)) }; // prettier-ignore
  const now = withGrounds(layers, GROUNDS, tile) as typeof layers;
  expect(all(now.land)).toEqual([layers.land.feature(1)]);
  expect(all(now.ways).map(({ properties }) => properties.kind)).toEqual([GroundKind.carts, 'highway=path']); // prettier-ignore
  expect(all(now.ways)[0]!.properties.width).toBeGreaterThan(1);
});

it('has a pond only from the year it was dug, and trees only from close by', () => {
  const dug = { courses: [{ ...COURSE, trees: [[...placeAt(10, 10), 8, 6]] as typeof COURSE.trees }], ponds: [{ ...GROUNDS.ponds[0]!, from: 2015 }] }; // prettier-ignore
  const kinds = (z: number, era?: number) => all((withGrounds({}, dug, at(z), era) as Record<string, ReturnType<typeof layer>>)[LAYER]).map(({ properties }) => properties.class); // prettier-ignore
  expect(kinds(12, 2010)).toEqual(['grass']);
  expect(kinds(12, 2016)).toEqual(['grass', 'water_area']);
  expect(kinds(16)).toContain('tree');
  expect(kinds(12)).not.toContain('tree');
});

it('is asked for only by the tiles that it lies in', () => {
  const box = [...placeAt(-60, 80), ...placeAt(300, -360)] as [number, number, number, number];
  expect(mayHold([box], tile)).toBe(true);
  expect(mayHold([box], { z: 0, x: 0, y: 0 })).toBe(false);
  expect(mayHold([box], at(16, placeAt(3000, 0)))).toBe(false);
  expect(mayHold([box], at(16, placeAt(0, -3000)))).toBe(false);
  expect(mayHold([], tile)).toBe(false);
});

it('has hot springs as grass with pools of water, and their trees and lamps from close by', () => {
  const laid = { courses: [], ponds: [], springs: [{ ...SPRINGS, from: 1990 }] };
  const props = (z: number, era?: number) => all((withGrounds({}, laid, at(z), era) as Record<string, ReturnType<typeof layer> | undefined>)[LAYER]).map(({ properties }) => properties); // prettier-ignore
  expect(props(14).map(({ class: name }) => name)).toEqual([
    'grass',
    'paving',
    'water_area',
    'water_area',
  ]);
  expect(props(14)[2]!.kind).toBe(GroundKind.pool);
  const close = props(16);
  expect(close.filter(({ class: name }) => name === 'tree')).toHaveLength(SPRINGS.trees.length);
  expect(close.find(({ class: name }) => name === 'furniture')).toMatchObject({ variant: 'lamp' });
  expect(props(16, 1980)).toEqual([]);
});

it('has bare ground where somebody builds, from the year it was cleared', () => {
  const ring = [placeAt(0, -10), placeAt(80, -10), placeAt(80, -90), placeAt(0, -90)];
  const cleared = { courses: [], ponds: [], sites: [{ id: 'site', ring, from: 2026 }] } as unknown as Grounds; // prettier-ignore
  const kinds = (era?: number) => all((withGrounds({}, cleared, tile, era) as Record<string, ReturnType<typeof layer>>)[LAYER]).map(({ properties }) => [properties.class, properties.kind]); // prettier-ignore
  expect(kinds()).toEqual([['paving', GroundKind.cleared]]);
  expect(kinds(2026)).toHaveLength(1);
  expect(kinds(2025)).toEqual([]);
});

it('has grass again where nobody goes on building, from the year it came back', () => {
  const ring = [placeAt(0, -10), placeAt(80, -10), placeAt(80, -90), placeAt(0, -90)];
  const cleared = { courses: [], ponds: [], sites: [{ id: 'site', ring, from: 2023, regrown: { from: 2026, bare: [], hollows: [] } }] } as unknown as Grounds; // prettier-ignore
  const classes = (era?: number) => all((withGrounds({}, cleared, tile, era) as Record<string, ReturnType<typeof layer>>)[LAYER]).map(({ properties }) => properties.class); // prettier-ignore
  expect([2022, 2023, 2025, 2026, undefined].map(classes)).toEqual([[], ['paving'], ['paving'], ['grass'], ['grass']]); // prettier-ignore
});

it('has the palms of a field as trees of today, from close by', () => {
  const open = { fields: [{ ring: [placeAt(0, 0), placeAt(90, 0), placeAt(90, 90)], way: 0, year: [[1, 'corn']], palms: [placeAt(20, 10), placeAt(60, 20)] }], gullies: [], tracks: [] } as Grounds['open']; // prettier-ignore
  const palms = (z: number, era?: number) => all((withGrounds({}, { courses: [], ponds: [], open }, at(z), era) as Record<string, ReturnType<typeof layer>>)[LAYER]); // prettier-ignore
  expect(palms(16).map(({ properties }) => properties)).toMatchObject([{ class: 'tree', variant: 'palm' }, { class: 'tree', variant: 'palm' }]); // prettier-ignore
  expect(palms(12)).toEqual([]);
  expect(palms(16, 1990)).toEqual([]);
});

it('lays a road that is closed from the year it was seen, and clears what stood on it', () => {
  const line = [placeAt(0, 0), placeAt(200, 0)] as [number, number][];
  const laid = { courses: [], ponds: [], roads: [{ id: 'new', name: 'New Road', line, wide: 14, made: 'concrete' as const, from: 2021 }] }; // prettier-ignore
  const tree = (x: number, y: number): TileFeatureLike => ({ type: 1, properties: { class: 'tree' }, loadGeometry: () => [[put(x, y)]] }); // prettier-ignore
  const house = (x: number, y: number): TileFeatureLike => ({ type: 3, properties: { class: 'building' }, loadGeometry: () => [[put(x, y), put(x + 6, y), put(x + 6, y + 6), put(x, y + 6), put(x, y)]] }); // prettier-ignore
  const layers = { trees: layer(tree(100, 3), tree(100, 40)), buildings: layer(house(100, -4), house(100, 9)) }; // prettier-ignore
  expect(withGrounds(layers, laid, tile, 2020)).toBe(layers);
  const now = withGrounds(layers, laid, tile) as Record<string, ReturnType<typeof layer>>;
  expect(all(now[LAYER]).map(({ properties }) => properties)).toEqual([
    expect.objectContaining({ class: 'road_minor', kind: GroundKind.closed, closed: true, made: 'concrete', name: 'New Road' }), // prettier-ignore
  ]);
  expect(all(now.trees)).toEqual([layers.trees.feature(1)]);
  expect(all(now.buildings)).toEqual([layers.buildings.feature(1)]);
});

it('takes the machines of a power station for no houses', () => {
  const ring = (x: number, y: number, side: number) => [placeAt(x, y), placeAt(x + side, y), placeAt(x + side, y + side), placeAt(x, y + side)] as [number, number][]; // prettier-ignore
  const station = {
    ...{ id: 'yard', name: 'Yard', yard: ring(0, 0, 200), gravel: [ring(0, 0, 100)] },
    ...{
      gates: [placeAt(100, 0)] as [number, number][],
      frames: [],
      buses: [],
      banks: [],
      high: 15,
    },
    units: [[...placeAt(150, 150), 0]] as [number, number, number][],
  };
  const house = (x: number, y: number): TileFeatureLike => ({
    ...{ type: 3, properties: { class: 'building' } },
    loadGeometry: () => [[put(x, y), put(x + 6, y), put(x + 6, y + 6), put(x, y + 6), put(x, y)]],
  });
  const layers = { buildings: layer(house(50, 50), house(147, 147), house(180, 20)) };
  const laid = { courses: [], ponds: [], stations: [station] };
  const now = withGrounds(layers, laid, tile) as Record<string, ReturnType<typeof layer>>;
  expect(all(now.buildings)).toEqual([layers.buildings.feature(2)]);
  expect(all(now[LAYER]).map(({ properties }) => properties.kind)).toEqual([GroundKind.power]);
});

it('lays the concrete of a loading yard, of today, without trees on it or on its earth', () => {
  const ring = (x: number) => [placeAt(x, 0), placeAt(x + 40, 0), placeAt(x + 40, 40), placeAt(x, 40)] as [number, number][]; // prettier-ignore
  const docks = [{ id: 'store', paved: ring(0) }, { id: 'warehouse', bare: ring(100) }] as Grounds['docks']; // prettier-ignore
  const tree = (x: number): TileFeatureLike => ({ type: 1, properties: { class: 'tree' }, loadGeometry: () => [[put(x, 20)]] }); // prettier-ignore
  const layers = { trees: layer(tree(20), tree(70), tree(120)) };
  expect(withGrounds(layers, { courses: [], ponds: [], docks }, tile, 2020)).toBe(layers);
  const now = withGrounds(layers, { courses: [], ponds: [], docks }, tile) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
  expect(all(now[LAYER]).map(({ properties }) => properties)).toMatchObject([{ class: 'paving', kind: GroundKind.docks }]); // prettier-ignore
  expect(all(now.trees)).toEqual([layers.trees.feature(1)]);
});

it('lays the yard of a terminal, of today, where nobody strolls and no tree of the map stands', () => {
  const ring = [placeAt(0, 0), placeAt(40, 0), placeAt(40, 40), placeAt(0, 40)] as [number, number][]; // prettier-ignore
  const tree = (x: number): TileFeatureLike => ({ type: 1, properties: { class: 'tree' }, loadGeometry: () => [[put(x, 20)]] }); // prettier-ignore
  const layers = { trees: layer(tree(20), tree(70)) },
    grounds = { courses: [], ponds: [], yards: [{ id: 'terminal-1', ring }] };
  expect(withGrounds(layers, grounds, tile, 2020)).toBe(layers);
  const now = withGrounds(layers, grounds, tile) as Record<string, ReturnType<typeof layer>>;
  expect(all(now[LAYER]).map(({ properties }) => properties)).toMatchObject([{ class: 'paving', kind: GroundKind.yard, variant: 'concrete', closed: true }]); // prettier-ignore
  expect(all(now.trees)).toEqual([layers.trees.feature(1)]);
});

it('has no shed left where the trucks of a loading yard stand', () => {
  const shed = (x: number): TileFeatureLike => ({ type: 3, properties: { class: 'building' }, loadGeometry: () => [[put(x, 10), put(x + 6, 10), put(x + 6, 16), put(x, 16), put(x, 10)]] }); // prettier-ignore
  const ring = [placeAt(0, 0), placeAt(40, 0), placeAt(40, 40), placeAt(0, 40)];
  const layers = { buildings: layer(shed(10), shed(60)) };
  const docks = [{ id: 'factory', paved: ring }] as unknown as Grounds['docks'];
  const now = withGrounds(layers, { courses: [], ponds: [], docks }, tile) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
  expect(all(now.buildings)).toEqual([layers.buildings.feature(1)]);
});

it('puts the lamps of a farm among those of the streets, today, and clears its bare ground of trees', () => {
  const lamp = { kind: 'lamp', at: [...placeAt(50, 50), 0], long: 1, wide: 1, high: 6, on: 0 };
  const bare = [placeAt(0, 0), placeAt(40, 0), placeAt(40, 40), placeAt(0, 40)];
  const works = [{ id: 'farm', bare, things: [lamp, { ...lamp, kind: 'silo' }] }] as unknown as Grounds['works']; // prettier-ignore
  const tree = (x: number): TileFeatureLike => ({ type: 1, properties: { class: 'tree' }, loadGeometry: () => [[put(x, 20)]] }); // prettier-ignore
  const layers = { trees: layer(tree(20), tree(70)) };
  expect(withGrounds(layers, { courses: [], ponds: [], works }, tile, 2020)).toBe(layers);
  const now = withGrounds(layers, { courses: [], ponds: [], works }, tile) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
  expect(all(now.trees)).toEqual([layers.trees.feature(1)]);
  const lamps = (z: number) => all((withGrounds({}, { courses: [], ponds: [], works }, at(z, placeAt(50, 50))) as Record<string, ReturnType<typeof layer>>)[LAYER]); // prettier-ignore
  expect(lamps(16).map(({ properties }) => properties)).toMatchObject([{ class: 'furniture', variant: 'lamp', lamp_bearing: 90 }]); // prettier-ignore
  expect(lamps(12)).toEqual([]);
});

it('leaves a fence open at its gates', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]; // prettier-ignore
  expect(fenced(line, [], 5)).toEqual([line]);
  const pieces = fenced(line, [{ x: 40, y: 1 }, { x: 100, y: 50 }, { x: 50, y: 60 }], 5); // prettier-ignore
  expect(pieces).toEqual([
    [{ x: 0, y: 0 }, { x: 35, y: 0 }],
    [{ x: 45, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 45 }],
    [{ x: 100, y: 55 }, { x: 100, y: 100 }],
  ]); // prettier-ignore
});

it('lays the paths of a garden, and has no tree on them or in its maze', () => {
  const near = at(16);
  const spot = (x: number, y: number) => lngLatToTile(near, ...placeAt(x, y));
  const tree = (x: number, y: number): TileFeatureLike => ({ type: 1, properties: { class: 'tree' }, loadGeometry: () => [[spot(x, y)]] }); // prettier-ignore
  const layers = { trees: layer(tree(40, 1), tree(0, 0), tree(40, 30)) };
  const now = withGrounds(layers, { courses: [], ponds: [], gardens: [GARDEN] }, near) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
  expect(all(now.trees)).toEqual([layers.trees.feature(2)]);
  expect(all(now[LAYER]).map(({ properties }) => properties.kind)).toEqual(GARDEN.paths.map(() => GroundKind.garden)); // prettier-ignore
});

it('has a dump, then grass with trees that grow, instead of the wood on the map', () => {
  const near = at(16);
  const wood: TileFeatureLike = { type: 3, properties: { class: 'trees', id: FOREST.of }, loadGeometry: () => [[{ x: 0, y: 0 }]] }; // prettier-ignore
  const other: TileFeatureLike = { ...wood, properties: { class: 'trees', id: 'osm:way/2' } };
  const now = (era?: number) => {
    const { land, [LAYER]: laid } = withGrounds({ land: layer(wood, other) }, { courses: [], ponds: [], forests: [FOREST] }, near, era) as Record<string, ReturnType<typeof layer>>; // prettier-ignore
    return { land: all(land).map(({ properties }) => properties.class), trees: all(laid).length };
  };
  expect(now(2016)).toEqual({ land: ['trees'], trees: 0 });
  // Saplings are too small to be trees yet.
  expect(now(2020)).toEqual({ land: ['grass', 'trees'], trees: 0 });
  expect(now()).toMatchObject({ land: ['grass', 'trees'] });
  expect(now().trees).toBeGreaterThan(20);
});

it('has a new road take the place of a street, and a rebuilt one as wide as it gets, with no cars at its curbs', () => {
  const line = [placeAt(0, 0), placeAt(200, 0)] as [number, number][];
  const street = (id: string): TileFeatureLike => ({ type: 2, properties: { id, class: 'road_minor', width: 6 }, loadGeometry: () => [line.map((at) => lngLatToTile(tile, ...at))] }); // prettier-ignore
  const laid = {
    ...{ courses: [], ponds: [] },
    roads: [{ id: 'new', line, wide: 8, made: 'earth' as const, from: 2025, instead: ['old'] }],
    streets: [{ id: 'avenue', name: 'Avenue', line, wide: 12, days: [100, 200] as [number, number], mouths: [], every: 24, room: [[], []] as [number[], number[]] }], // prettier-ignore
  };
  const layers = { roads: layer(street('old'), street('avenue'), street('other')) };
  const now = (era?: number) => all((withGrounds(layers, laid, tile, era) as typeof layers).roads).map(({ properties }) => properties); // prettier-ignore
  expect(now()).toMatchObject([{ id: 'avenue', width: 12, parking: false }, { id: 'other', width: 6 }]); // prettier-ignore
  expect(now(2020).map(({ id }) => id)).toContain('old');
});
