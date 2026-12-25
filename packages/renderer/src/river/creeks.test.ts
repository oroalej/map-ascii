import type { Relief } from '@atlas/shared';
import { expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { CREEKS, Creeks, creeksOf, type MudAt } from './creeks';

const tile = { z: 16, x: 55188, y: 30275 };
const unit = 1 / metersPerUnit(tile);
/** So many meters east and south of the tile's middle. */
const at = (x: number, y: number) => ({ x: EXTENT / 2 + x * unit, y: EXTENT / 2 + y * unit });
const place = (x: number, y: number) => tileToLngLat(tile, at(x, y));
/** A tile with one creek that runs east through its middle, and on over its edges. */
function withCreek(): LifeTile {
  const b = new LifeBuilder();
  b.line([at(0, 100), at(50, 100)], LifeLine.path, 2);
  b.creek([{ x: -300, y: EXTENT / 2 }, at(0, 0), { x: EXTENT + 300, y: EXTENT / 2 }]);
  return { key: 'creek', tile, life: b.finish() };
}
const run = (creeks: Creeks, from: number, seconds: number, swell: number, mud?: MudAt) => {
  for (let t = 0; t <= seconds; t += 0.25) creeks.step(from + t, 0.25, swell, mud);
};

it('lays a creek out down its line, within its own tile, never narrower than its least', () => {
  const [creek, ...others] = creeksOf(withCreek());
  expect(others).toEqual([]);
  const { steps } = creek!;
  const inTile = EXTENT / unit;
  expect(steps.length).toBeGreaterThan((0.9 * inTile) / CREEKS.step);
  expect(steps.at(-1)!.along - steps[0]!.along).toBeLessThan(inTile + 2 * CREEKS.step);
  for (const { east, south, left, right } of steps) {
    expect(east).toBeCloseTo(1, 1);
    expect(south).toBeCloseTo(0, 1);
    for (const bank of [left, right]) {
      expect(bank).toBeGreaterThanOrEqual(CREEKS.half[0]);
      expect(bank).toBeLessThanOrEqual(CREEKS.half[1]);
    }
  }
});

it('is only a line until it pours, rises within seconds, and drops again more slowly', () => {
  const creeks = new Creeks();
  const life = withCreek();
  creeks.update([life]);
  run(creeks, 0, 5, 0);
  expect(creeks.high).toBe(false);
  expect(creeks.beside(place(0, 0))).toBeUndefined();
  // One that is there as the rain begins.
  creeks.step(6, 0.25, 0.01);
  run(creeks, 7, CREEKS.rises / 2, 1);
  const half = creeks.places([-180, -90, 180, 90])[0]!.risen;
  expect(half).toBeGreaterThan(0.3);
  expect(half).toBeLessThan(0.7);
  run(creeks, 20, CREEKS.rises, 1);
  expect(creeks.places([-180, -90, 180, 90])[0]!.risen).toBe(1);
  run(creeks, 40, CREEKS.rises, 0);
  expect(creeks.high).toBe(true);
  run(creeks, 60, CREEKS.falls, 0);
  expect(creeks.high).toBe(false);
  expect(creeks.places([-180, -90, 180, 90])).toEqual([]);
});

it('stands as high as it should where the map is opened, and also with the mud from the mountain', () => {
  const creeks = new Creeks();
  creeks.update([withCreek()]);
  let looked = 0;
  const mud = () => (looked++, () => CREEKS.mud[1]);
  creeks.step(0, 0.1, 0, mud);
  creeks.step(1, 0.1, 0, mud);
  // Where a creek is on the way of the mud never changes.
  expect(looked).toBe(1);
  expect(creeks.places([-180, -90, 180, 90])[0]!.risen).toBe(1);
  creeks.clear();
  expect(creeks.high).toBe(false);
});

it('knows who is close to its water, and that the others are not', () => {
  const creeks = new Creeks();
  creeks.update([withCreek()]);
  creeks.step(0, 0.1, 1);
  expect(creeks.beside(place(10, 1))!.away).toBe(0);
  const near = creeks.beside(place(10, CREEKS.half[1] + 4))!;
  expect(near.away).toBeGreaterThan(1);
  expect(near.away).toBeLessThan(CREEKS.near);
  expect(creeks.beside(place(10, 30))).toBeUndefined();
});

it('keeps its height when more tiles come', () => {
  const creeks = new Creeks();
  const life = withCreek();
  creeks.update([life]);
  creeks.step(0, 0.1, 0.4);
  creeks.update([life]);
  creeks.step(0.1, 0.1, 1);
  expect(creeks.places([-180, -90, 180, 90])[0]!.risen).toBeLessThan(0.45);
});

it('is laid out a tile at a time, once, and keeps how high it stands when the land is known', () => {
  const creeks = new Creeks();
  const life = withCreek();
  creeks.update([life, { ...withCreek(), key: 'other' }]);
  // More are left after the first.
  expect(creeks.lay(undefined)).toBe(true);
  expect(creeks.laid).toHaveLength(1);
  expect(creeks.lay(undefined)).toBe(true);
  expect(creeks.lay(undefined)).toBe(false);
  const { laid } = creeks;
  expect(laid).toHaveLength(2);
  expect(creeks.laid).toBe(laid);
  creeks.step(0, 0.1, 1);
  const steep = { bounds: [123, 13, 124, 14], cols: 2, rows: 2, unit: 1, heights: [0, 0, 0, 0] };
  creeks.lay(steep as unknown as Relief, true);
  expect(creeks.laid).not.toBe(laid);
  for (const { creeks: all, relief } of creeks.laid) {
    expect(relief).toBe(steep);
    expect(all.every(({ risen }) => risen === 1)).toBe(true);
  }
  // Flat land has no rapids.
  expect(creeks.rapids([-180, -90, 180, 90])).toEqual([]);
});
