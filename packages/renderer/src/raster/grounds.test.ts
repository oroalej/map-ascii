import type { Grounds } from '@atlas/shared';
import { expect, it } from 'vitest';
import { COURSE, GROUNDS } from '../grounds/testing';
import { HERE, placeAt } from '../wildlife/frog-testing';
import type { TileFeatureLike } from './geometry';
import { GroundKind, GROUNDS as LAYER, mayHold, withGrounds } from './grounds';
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
