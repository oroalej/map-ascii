import { expect, it } from 'vitest';
import type { VisibleLamp } from '../life/lights';
import { headsTogether } from './lights';

const east = (m: number): [number, number] => [123.19 + m / 108_190, 13.62];
const lamp = (at: number, low = true) =>
  ({ pool: east(at), east: east(at + 9), north: east(at), low: low || undefined }) as VisibleLamp;

it('has the heads of one lantern share its light and shine from the middle of them', () => {
  const lamps = [lamp(0), lamp(0.6), lamp(1.2), lamp(15), lamp(30, false), lamp(31, false)];
  headsTogether(lamps);
  expect(lamps.map(({ level = 1 }) => level)).toEqual([1 / 3, 1 / 3, 1 / 3, 1, 1, 1]);
  for (const { pool, east: rim } of lamps.slice(0, 3)) {
    expect(pool[0]).toBeCloseTo(east(0.6)[0], 9);
    // Each still reaches as far.
    expect(rim[0]).toBeCloseTo(east(9.6)[0], 9);
  }
  expect(lamps[3]!.pool).toEqual(east(15));
});
