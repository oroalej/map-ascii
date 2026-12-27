import { expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { TreeTile } from '../species';
import type { StreetFixture } from './fixtures';
import { lightOn, SHADE, shadesOf, stillCasters, tileAt } from './headlight-shadows';
import type { Stander } from './headlights';

const someone = (x: number, y: number, over: Partial<Stander> = {}): Stander => ({
  x,
  y,
  half: [0.35, 0.35],
  way: [0, 1],
  ...over,
});
/** A vehicle that heads east; down the screen is to its right. */
const lamps = (x = 0, y = 0) => ({ x, y, way: [1, 0], light: { reach: 24 } }) as const;
/** The angle of the first one's shadow, degrees from straight ahead. */
const angle = ([one]: ReturnType<typeof shadesOf>) => (Math.atan2(one![1], one![0]) * 180) / Math.PI; // prettier-ignore

it('throws a shadow straight away from the lamps, from whoever stands there on', () => {
  const [[x, y, from, half] = []] = shadesOf(lamps(), [someone(6, 8)], []);
  expect([x, y]).toEqual([0.6, 0.8]);
  expect(from).toBeCloseTo(10 + 0.6 * 2 * 0.35 * 0.7, 1);
  expect(from).toBeGreaterThan(10);
  expect(half).toBeCloseTo(0.35 * 1.4);
});

it('swings round, and faster and faster, as the lamps come up and pass', () => {
  const still = [{ x: 30, y: 4, half: 0.16 }];
  const angles = [10, 15, 20, 25, 28].map((x) => angle(shadesOf(lamps(x), [], still)));
  const turns = angles.slice(1).map((next, i) => next - angles[i]!);
  expect(angles[0]).toBeLessThan(15);
  expect(angles.at(-1)).toBeGreaterThan(60);
  for (const [i, turn] of turns.entries()) expect(turn).toBeGreaterThan(i ? turns[i - 1]! * 0.9 : 0); // prettier-ignore
  // Once they have, there is none.
  expect(shadesOf(lamps(30.1), [], still)).toEqual([]);
});

it('leaves out who is behind the lamps, far to the side or out of their light', () => {
  const [reach, aside] = lightOn({ reach: 24 });
  expect(reach).toBeGreaterThan(24);
  const none = [someone(-5, 0), someone(1, 8), someone(reach + 1, 0), someone(aside, aside)];
  expect(shadesOf(lamps(), none, [])).toEqual([]);
  // Fog swallows the light, and so the shadows.
  const far = [someone(20, 0)];
  expect(shadesOf(lamps(), far, [])).toHaveLength(1);
  expect(shadesOf({ ...lamps(), light: { reach: 12 } }, far, [])).toEqual([]);
});

it('takes a vehicle as wide as its lamps see it', () => {
  const car = { half: [2.2, 0.9] as const };
  const half = (way: readonly [number, number]) => shadesOf(lamps(), [someone(12, 0, { ...car, way })], [])[0]![3]; // prettier-ignore
  expect(half([1, 0])).toBeCloseTo(0.9);
  expect(half([0, 1])).toBeCloseTo(2.2);
});

it('keeps to the nearest, nearest first, of who moves and of what stands', () => {
  const moving = Array.from({ length: 10 }, (_, i) => someone(20 - i, 0));
  const still = Array.from({ length: 10 }, (_, i) => ({ x: 3 + i / 2, y: 1, half: 0.16 }));
  const found = shadesOf(lamps(), moving, still).map(([, , from]) => from);
  expect(found).toHaveLength(SHADE.casters);
  expect(found).toEqual([...found].sort((a, b) => a - b));
  expect(found[0]).toBeLessThan(4);
  expect(SHADE.casters % 4).toBe(0);
});

const tile = tileAt(123.19, 13.62);
const unit = metersPerUnit(tile);
const place = (east: number, south: number) =>
  tileToLngLat(tile, { x: 2048 + east / unit, y: 2048 + south / unit });
const at = ({ x, y }: { x: number; y: number }) => [x, y].map((n) => Math.round((n - 2048) * unit));

it('finds the tile a place is in', () => {
  const { x, y } = lngLatToTile(tile, 123.19, 13.62);
  for (const n of [x, y]) expect(n >= 0 && n < 4096).toBe(true);
});

it('has the posts in the street and the trunks of trees, each once', () => {
  const lamp = { kind: 'streetlight', base: place(0, 0), tip: place(0, 3) };
  const pole = { kind: 'utility-pole', pole: { at: place(10, 0) } };
  const signal = { kind: 'signal', base: place(20, 0), tip: place(20, 2) };
  const other = { kind: 'palay', from: place(30, 0), to: place(40, 0) };
  const fixtures = [lamp, { ...signal, base: lamp.base }, pole, signal, other] as unknown as StreetFixture[]; // prettier-ignore
  const tree = (east: number, high: number) => [2048 + east / unit, 2048 + 5 / unit, 3 / unit, high, 7, 0]; // prettier-ignore
  const grove = (...trees: number[][]): TreeTile => ({
    tile,
    mesh: { trees: { records: Float32Array.from(trees.flat()) } },
  });
  // The second tile has one of the first's too.
  const tiles = [grove(tree(0, 8), tree(8, 30), tree(16, 1.2)), grove(tree(8, 30)), { tile, mesh: {} }]; // prettier-ignore
  const found = stillCasters(fixtures, tiles, tile);
  // And those of a billboard, once.
  expect(stillCasters(fixtures, tiles, tile, [[0.5, 0.5], [0.5, 0.5]])).toHaveLength(found.length + 1); // prettier-ignore
  expect(found.map(at)).toEqual([[0, 0], [10, 0], [20, 0], [0, 5], [8, 5]]); // prettier-ignore
  const [post, , , thin, thick] = found.map(({ half }) => half);
  expect(post).toBe(SHADE.post);
  expect(thin).toBeLessThan(thick!);
  expect(thick).toBe(SHADE.trunk.most);
});
