import { expect, it } from 'vitest';
import type { BoardLamps } from '@atlas/shared';
import { PATTERN } from '../drawings/upright';
import { DARK, FLOODS, Form, packHeads, rayTo, shadesOf, type Light } from '../life/lamp-shadows';
import { floodReach, ENDS, SOURCES, TARP } from '../life/light-sources';
import { LAMPS, lampsOf, lightingOf, luxOn, shinesOf } from './lamps';

const size = { width: 12, low: 8, top: 16 };
const top: BoardLamps = { top: [0.25, 0.75], reach: 2 };
const steps = (lit: number) =>
  Array.from({ length: PATTERN.across * PATTERN.down }, (_, i) => Math.floor((-lit - 2) / (PATTERN.steps + 1) ** i) % (PATTERN.steps + 1)); // prettier-ignore

/** Those of a board that faces down the screen, m from its middle. */
function light(lamps: BoardLamps, over: Partial<Light> = {}): Light {
  const [, spill] = shinesOf({ at: [0, 0], way: [0, 1], half: 6 }, size, lightingOf(size, lamps), 1, [1, 1, 1], [1, 1, 1]); // prettier-ignore
  const { source, floods, ahead, half } = spill!;
  const reach = floodReach(source, FLOODS.beam, floods!.heads & 7, ENDS);
  return { ...DARK, ...source, ...floods!, form: Form.flood, x: 0, y: ahead!, wayX: 0, wayY: 1, half: half!, reach, ...over }; // prettier-ignore
}
const comes = (lamp: Light, x: number, y: number) =>
  rayTo(lamp, x, y, { light: 0, fromX: 0, fromY: 0, far: 0 }).light;

it('has three at the foot of a board, unless its pack says where they are; none on one that nobody rents', () => {
  expect(lampsOf({}).foot).toHaveLength(3);
  expect(lampsOf({ empty: true })).toEqual({});
  expect(lampsOf({ lamps: top, empty: true })).toBe(top);
});

it('lights a tarp the most by its lamps, and gives half of that back', () => {
  const all = { front: lightingOf(size, top), foot: lightingOf(size, { foot: [0.25, 0.75], reach: 2 }) }; // prettier-ignore
  expect(luxOn(size, top, -3, 7)).toBeGreaterThan(4 * luxOn(size, top, -3, 1));
  expect(luxOn(size, top, -3, 7)).toBeGreaterThan(1.3 * luxOn(size, top, 0, 7));
  expect(luxOn(size, top, -3, 7)).toBeCloseTo(luxOn(size, top, 3, 7));
  const [upper, lower] = [steps(all.front.front).slice(0, 4), steps(all.front.front).slice(4)];
  upper.forEach((step, i) => expect(step).toBeGreaterThan(lower[i]!));
  // The other way round from below, by as much.
  expect(steps(all.foot.front)).toEqual([...lower, ...upper]);
  expect(all.foot.candela).toBeCloseTo(all.front.candela);
  expect(all.front.high).toBeGreaterThan(12);
  // A third to six tenths of what the lamps give comes to it.
  const lumens = (2 * 2 * Math.PI * SOURCES.board.candela) / (FLOODS.beam + 1);
  const share = (all.front.candela * Math.PI) / TARP / lumens;
  expect(share).toBeGreaterThan(0.33);
  expect(share).toBeLessThan(0.6);
});

it('is brighter on the side where the lamps are', () => {
  const { front, halves } = lightingOf(size, { top: [0.1, 0.4], reach: 1 });
  const [first, , , last] = steps(front);
  expect(first).toBeGreaterThan(last! + 2);
  expect(halves[0]).toBeGreaterThan(1.6);
  expect(halves[0] + halves[1]).toBeCloseTo(2);
});

it('leaves one without lamps dark, whose edge is made out all the same', () => {
  const { front, edge, candela, floods } = lightingOf(size, {});
  expect([candela, floods]).toEqual([0, undefined]);
  expect(new Set(steps(front))).toEqual(new Set([LAMPS.none]));
  expect(new Set(steps(edge))).toEqual(new Set([LAMPS.edge]));
  expect(shinesOf({ at: [0, 0], way: [0, 1], half: 6 }, size, lightingOf(size, {}), 1, [1, 1, 1], [1, 1, 1])).toEqual([]); // prettier-ignore
});

it('shines down past a board from above, but not from its foot', () => {
  const of = (lamps: BoardLamps, up = 1) =>
    shinesOf({ at: [0, 0], way: [0, 1], half: 6 }, size, lightingOf(size, lamps), up, [0, 0, 1], [1, 1, 1]); // prettier-ignore
  expect(of({ foot: [0.5] })).toHaveLength(1);
  const [tarp, spill] = of(top);
  expect(tarp!.colors[0].map((part) => part.toFixed(3))).toEqual(['0.000', '0.000', '1.000']);
  expect(spill!.source.high).toBeCloseTo(16.6);
  expect(spill!.ahead).toBe(2);
  // A tarp that is down shines no more, and keeps nothing off.
  const [bare, ...others] = of(top, 0);
  expect(others).toEqual([]);
  expect(bare!.floods!.before).toBe(0);
});

it('lights what is before and under the board, and leaves its shadow behind', () => {
  const lamp = light(top);
  // Two lamps 16.6 m up, straight below one of them.
  const [near, far] = [comes(lamp, -3, 2), comes(lamp, -3, 14)];
  expect(near).toBeGreaterThan(30);
  expect(near).toBeLessThan(50);
  expect(far).toBeLessThan(near / 3);
  // Under its lower edge the light goes on for 2 × 16.6 ÷ 8.6 m from the lamps, and there it ends.
  expect(comes(lamp, 0, -1.5)).toBeGreaterThan(20);
  expect(comes(lamp, 0, -2.2)).toBe(0);
  expect(comes(lamp, 0, -20)).toBe(0);
  // Past its ends it goes on.
  expect(comes(lamp, 14, -4)).toBeGreaterThan(1);
  expect(comes(light(top, { before: 0, widens: 1e6 }), 0, -8)).toBeGreaterThan(5);
});

it('has whoever stands in it throw a shadow, of the lamp that gives them the most', () => {
  const lamp = light(top);
  const told: number[] = [];
  shadesOf(-3, 6, 0, [lamp], 1, (which) => told.push(which));
  expect(told).toEqual([0]);
  const ray = rayTo(lamp, -4, 6, { light: 0, fromX: 0, fromY: 0, far: 0 });
  // The left one, for whoever stands before it and looks up the screen.
  expect([ray.fromX, ray.fromY].map(Math.round)).toEqual([-3, 2]);
});

it('has the places of up to four lamps in one number', () => {
  const heads = packHeads([0, 0.5, 1, 0.25]);
  expect(heads & 7).toBe(4);
  expect(Math.fround(heads)).toBe(heads);
  expect([0, 1, 2, 3].map((i) => ((heads >> (3 + 5 * i)) & 31) / 31).map((at) => Math.round(at * 10) / 10)).toEqual([0, 0.5, 1, 0.3]); // prettier-ignore
});
