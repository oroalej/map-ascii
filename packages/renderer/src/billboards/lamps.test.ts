import { expect, it } from 'vitest';
import type { BoardLamps } from '@atlas/shared';
import { PATTERN } from '../drawings/upright';
import { DARK, FLOODS, Form, packHeads, rayTo, shadesOf, type Light } from '../life/lamp-shadows';
import { floodReach, ENDS, SOURCES, TARP } from '../life/light-sources';
import { TOP } from '../drawings/board-top';
import { LAMPS, lampsOf, lightingOf, luxOn, shinesOf, stackOf } from './lamps';

const size = { width: 12, low: 8, top: 16 };
const top: BoardLamps = { top: [0.25, 0.75], reach: 2 };
const steps = (lit: number) =>
  Array.from({ length: PATTERN.across * PATTERN.down }, (_, i) => Math.floor((-lit - 2) / (PATTERN.steps + 1) ** i) % (PATTERN.steps + 1)); // prettier-ignore

/** Those of a board that faces down the screen, m from its middle. */
function light(
  lamps: BoardLamps,
  over: Partial<Light> = {},
  of = size,
  stack = stackOf({ ...of, at: [0, 0] }, []),
): Light {
  // prettier-ignore
  const [, spill] = shinesOf({ at: [0, 0], way: [0, 1], half: 6 }, of, lightingOf(of, lamps, stack), 1, [1, 1, 1], [1, 1, 1]); // prettier-ignore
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
  // 2 m before its front.
  expect(spill!.ahead).toBe(2 + TOP.deep);
  // A tarp that is down shines no more, and keeps nothing off.
  const [bare, ...others] = of(top, 0);
  expect(others).toEqual([]);
  expect(bare!.floods!.widens).toBe(0);
});

it('has what is still up on the other side of a board keep the light off that comes through a torn one', () => {
  const spill = (backed: boolean) =>
    shinesOf({ at: [0, 0], way: [0, 1], half: 6 }, size, lightingOf(size, top), 0, [1, 1, 1], [1, 1, 1], backed)[0]!.floods!; // prettier-ignore
  const at = (backed: boolean) => comes(light(top, spill(backed)), 0, -8);
  expect(at(false)).toBeGreaterThan(5);
  expect(at(true)).toBe(0);
});

it('lights what is before and under the board, and leaves its shadow behind', () => {
  const lamp = light(top);
  // Two lamps 16.6 m up, straight below one of them.
  const [near, far] = [comes(lamp, -3, 2), comes(lamp, -3, 14)];
  expect(near).toBeGreaterThan(30);
  expect(near).toBeLessThan(50);
  expect(far).toBeLessThan(near / 3);
  // Under its lower edge the light goes on for 2 × 16.6 ÷ 8.6 m from the lamps, and there it ends.
  expect(comes(lamp, 0, -1.2)).toBeGreaterThan(20);
  expect(comes(lamp, 0, -1.4)).toBe(0);
  expect(comes(lamp, 0, -20)).toBe(0);
  // Past its ends it goes on.
  expect(comes(lamp, 14, -4)).toBeGreaterThan(1);
  expect(comes(light(top, { widens: 0 }), 0, -8)).toBeGreaterThan(5);
});

/** Whether a ray from a lamp to the ground meets the steel box of a board on its way, step by step. */
function meets(
  { width, low, top: high }: typeof size,
  from: readonly number[],
  x: number,
  y: number,
) {
  // prettier-ignore
  for (let i = 0; i < 4000; i++) {
    const so = i / 4000;
    const [a, b, c] = [from[0]! + (x - from[0]!) * so, from[1]! + (y - from[1]!) * so, from[2]! * (1 - so)]; // prettier-ignore
    if (Math.abs(a) < width / 2 && Math.abs(b) < TOP.deep && c > low && c < high) return true;
  }
  return false;
}

it('keeps the light off wherever the board is in its way, as thick as it is', () => {
  // A low one with its lamp close by: past the edge of a sheet its light would come down 13 m behind it.
  for (const [board, reach] of [
    [size, 2],
    [{ width: 12, low: 1, top: 5 }, 0.6],
    [{ width: 12, low: 1, top: 2.5 }, 0.4],
  ] as const) {
    // prettier-ignore
    const lamp = light({ top: [15 / 31], reach }, { reach: 1e3 }, board);
    const from = [12 * (15 / 31 - 0.5), TOP.deep + reach, board.top + SOURCES.board.high];
    const wrong: number[][] = [];
    let kept = 0;
    for (let x = -15; x <= 15; x += 1.37)
      for (let y = -40; y < 8; y += 0.73) {
        const met = meets(board, from, x, y);
        kept += Number(met);
        if (met !== (comes(lamp, x, y) === 0)) wrong.push([x, y]);
      }
    expect(kept).toBeGreaterThan(200);
    expect(wrong).toEqual([]);
  }
});

it('knows the boards over and under one: neither lets light through between them', () => {
  const at = [0, 0] as const;
  const [lower, upper] = [
    { at, width: 12, low: 1, top: 5 },
    { at, width: 12, low: 5.3, top: 12 },
  ];
  expect(stackOf(lower, [lower, upper])).toEqual({ low: 1, closed: true });
  expect(stackOf(upper, [lower, upper])).toEqual({ low: 1, closed: false });
  // A bare frame, one far over it and one elsewhere are not in its way.
  expect(stackOf(lower, [lower, { ...upper, empty: true }]).closed).toBe(false);
  expect(stackOf(lower, [lower, { ...upper, low: 6 }]).closed).toBe(false);
  expect(stackOf(lower, [lower, { ...upper, at: [1, 0] }]).closed).toBe(false);
  // Close to its board a lamp gives a little far behind it, over the top; with another one there it doesn't.
  const lamps = { top: [0.5], reach: 0.4 };
  expect(comes(light(lamps, { reach: 1e3 }, lower), 0, -20)).toBeGreaterThan(0);
  const all = [lower, upper];
  const closed = light(lamps, { reach: 1e3 }, lower, stackOf(lower, all));
  expect(comes(closed, 0, -20)).toBe(0);
  expect(comes(closed, 0, 3)).toBeGreaterThan(5);
  // Under the upper one the lower one is in the way.
  const spill = light(top, {}, upper, stackOf(upper, all));
  expect([comes(light(top, {}, upper), 0, -0.7), comes(spill, 0, -0.7)].map((lux) => lux > 0)).toEqual([true, false]); // prettier-ignore
});

it('has whoever stands in it throw a shadow, of the lamp that gives them the most', () => {
  const lamp = light(top);
  const told: number[] = [];
  shadesOf(-3, 6, 0, [lamp], 1, (which) => told.push(which));
  expect(told).toEqual([0]);
  const ray = rayTo(lamp, -4, 6, { light: 0, fromX: 0, fromY: 0, far: 0 });
  // The left one, for whoever stands before it and looks up the screen.
  expect([ray.fromX, ray.fromY].map(Math.round)).toEqual([-3, 3]);
});

it('has the places of up to four lamps in one number', () => {
  const heads = packHeads([0, 0.5, 1, 0.25]);
  expect(heads & 7).toBe(4);
  const closed = packHeads([0, 0.5, 1, 0.25], true);
  expect(closed).toBe(heads + FLOODS.closed);
  expect(packHeads([1, 1, 1, 1])).toBeLessThan(FLOODS.closed);
  expect([heads, closed].map(Math.fround)).toEqual([heads, closed]);
  expect([0, 1, 2, 3].map((i) => ((heads >> (3 + 5 * i)) & 31) / 31).map((at) => Math.round(at * 10) / 10)).toEqual([0, 0.5, 1, 0.3]); // prettier-ignore
});
