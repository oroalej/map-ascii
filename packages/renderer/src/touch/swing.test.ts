import { expect, it } from 'vitest';
import type { Grid, GridPlacement, View } from '../grid';
import { SWINGS } from '../shaders/lean';
import { eased, swingUniforms } from './swing';
import type { LiveTouch } from './touches';

const steps = (from: number, to: number) =>
  Array.from({ length: Math.round((to - from) * 100) }, (_, i) => from + i / 100);
const jump = (age: number) => Math.cos(2 * Math.PI * 2.8 * age) * Math.max(0, 1 - age / 1.4) ** 1.5;

it('comes from rest, never jumps as the crown does, and ends at rest', () => {
  const lean = steps(-0.1, 1.6).map((age) => eased(jump, age));
  expect(lean.slice(0, 10).every((at) => at === 0)).toBe(true);
  expect(Math.max(...lean)).toBeGreaterThan(0.5);
  const moves = lean.slice(1).map((at, i) => Math.abs(at - lean[i]!));
  expect(Math.max(...moves)).toBeLessThan(0.3);
  expect(Math.abs(lean.at(-1)!)).toBe(0);
});

const at = {
  placement: { toCell: (lng: number, lat: number) => [lng, lat] },
  grid: { shiftX: 5, shiftY: 7 },
  view: { cellDev: { w: 2, h: 4 } },
} as unknown as { placement: GridPlacement; grid: Grid; view: View };
const shaken = (over: Partial<LiveTouch> = {}) =>
  ({ id: 1, at: [0, 0], age: 0.3, seconds: 1.4, layer: 'over', shake: () => 1, crown: { at: [50, 60], radius: 3, high: 10 }, ...over }) as LiveTouch; // prettier-ignore

it('says where the shadow of the crown lies, not the click, and swings it by less than its radius', () => {
  // It falls to the west, a meter to a meter of height; ten px to a meter.
  const { u_swings, u_swung } = swingUniforms([shaken()], at, [-1, 0, 1], 10, 8);
  expect(u_swings).toHaveLength(4 * SWINGS);
  expect(u_swung).toHaveLength(2 * SWINGS);
  expect(u_swings.slice(0, 4)).toEqual(
    [27, 233, 38.4, 30].map((n) => expect.closeTo(n, 1) as number),
  );
  expect(u_swings.slice(4).every((n) => n === 0)).toBe(true);
  expect(u_swung.slice(0, 2)).toEqual([expect.closeTo(12), expect.closeTo(12)]);
  const palm = shaken({ crown: { at: [50, 60], radius: 3, high: 10, palm: true } });
  expect(swingUniforms([palm], at, [-1, 0, 1], 10, 8).u_swings[0]).toBeCloseTo(95 - 88);
  const small = shaken({ crown: { at: [50, 60], radius: 1, high: 3 } });
  expect(swingUniforms([small], at, [-1, 0, 1], 10, 8).u_swung[0]).toBeCloseTo(4);
});

it('keeps to the latest, and to trees that are shaken', () => {
  const many = [1, 2, 3, 4].map((x) => shaken({ crown: { at: [x, 0], radius: 3, high: 0 } }));
  const { u_swings } = swingUniforms([...many, shaken({ shake: undefined })], at, [1, 0, 1], 10, 8); // prettier-ignore
  expect([0, 4, 8].map((i) => u_swings[i])).toEqual([3, 1, -1]);
  expect(swingUniforms(undefined, at, [1, 0, 1], 10, 8).u_swings.every((n) => n === 0)).toBe(true);
});
