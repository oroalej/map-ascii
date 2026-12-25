import { describe, expect, it } from 'vitest';
import { unproject } from '../camera';
import {
  depthAt,
  FLOOD,
  floodAt,
  floodInView,
  floodLevel,
  floodOverMap,
  floodUniforms,
  leaves,
  lowAt,
  lowlandsOf,
  pondAt,
  stepSoak,
  stoodAt,
  swellOf,
  type Flood,
  type Pond,
} from './flood';
import { RAINS } from './showers';
import { SKY, skyAnchor, skyGrid, type Meters } from './sky';

const anchor = skyAnchor([123.1, 13.5, 123.3, 13.7]);
const places = Array.from({ length: 4000 }, (_, i): Meters => [
  ((i * 7919) % 8192) - 4096,
  ((i * 104729) % 8192) - 4096,
]);
const share = (level: number, deeper = 0) =>
  places.filter((at) => floodAt(at, level, []) > deeper).length / places.length;

describe('how much rain the ground holds', () => {
  it('floods after minutes of hard rain, in a storm within one, and never in lighter rain', () => {
    expect(floodLevel(stepSoak(0, 1, FLOOD.from))).toBe(0);
    expect(floodLevel(stepSoak(0, 1, 300))).toBeGreaterThan(0.3);
    expect(floodLevel(stepSoak(0, FLOOD.storm, 60))).toBeGreaterThan(0.1);
    expect(floodLevel(stepSoak(0, FLOOD.storm, 150))).toBe(1);
    for (const { rain } of [RAINS.drizzle, RAINS.sunshower, RAINS.steady])
      expect(stepSoak(0, rain[1], 3600)).toBe(0);
  });
  it('drains when the rain is over', () => {
    let soak: number = FLOOD.full;
    for (let i = 0; i < FLOOD.drain; i += 10) soak = stepSoak(soak, 0, 10);
    expect(floodLevel(soak)).toBeCloseTo(0);
    expect(stepSoak(soak, 0, 1e6)).toBe(0);
    // Slower while lighter rain goes on.
    const [dry, wet] = [0, 0.5].map((rain) => stepSoak(FLOOD.full, rain, 60));
    expect(wet!).toBeGreaterThan(dry!);
    expect(wet!).toBeLessThan(FLOOD.full);
  });
});

describe('where the water stands', () => {
  it('rises from the low places, and never over the whole city', () => {
    const shares = [0, 0.25, 0.5, 0.75, 1].map((level) => share(level));
    expect(shares[0]).toBe(0);
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThan(shares[i - 1]!);
    expect(shares.at(-1)).toBeGreaterThan(0.1);
    expect(shares.at(-1)).toBeLessThan(0.25);
    // Deep enough for tricycles to stay out only here and there.
    expect(share(1, 0.33)).toBeGreaterThan(0.01);
    expect(share(1, 0.33)).toBeLessThan(0.12);
    expect(share(1, FLOOD.deepest)).toBe(0);
  });
  it('creeps in from the bottom of a hollow, and never fills one at once', () => {
    const step = 1 / 64;
    const shares = Array.from({ length: 65 }, (_, i) => share(i * step));
    for (let i = 1; i < shares.length; i++) expect(shares[i]! - shares[i - 1]!).toBeLessThan(0.01);
    // Whoever has it before their door sees it rise by a few centimeters in a second.
    for (const at of places)
      for (let level = step; level < 0.4; level += step)
        if (floodAt(at, level - step, []) <= 0) expect(floodAt(at, level, [])).toBeLessThan(0.045);
  });
  it('leaves a place at the height that says so', () => {
    for (const at of places.slice(0, 500)) {
      const stood = stoodAt(at, 0.8, []);
      if (stood <= 0) continue;
      const level = leaves(stood, 0.8);
      expect(floodAt(at, level + 0.005, [])).toBeGreaterThan(0);
      expect(floodAt(at, level - 0.005, [])).toBeLessThanOrEqual(0);
    }
  });
  it('is where the lie of the land has it, told in full or only as far as it matters', () => {
    for (const level of [0.1, 0.5, 1])
      for (const at of places.slice(0, 500)) {
        const deep = depthAt(lowAt(at, []), level);
        if (deep > 0) expect(floodAt(at, level, [])).toBe(deep);
        else expect(floodAt(at, level, [])).toBeLessThanOrEqual(0);
      }
  });
  it('knows of a place that is dry again how deep the water stood there', () => {
    for (const at of places.slice(0, 500)) {
      const deep = floodAt(at, 0.7, []);
      if (deep > 0 && deep < FLOOD.deepest) expect(stoodAt(at, 0.7, [])).toBeCloseTo(deep, 9);
      else if (deep > 0) expect(stoodAt(at, 0.7, [])).toBeGreaterThanOrEqual(deep);
      else expect(stoodAt(at, 0.7, [])).toBeLessThanOrEqual(0);
    }
  });
  it('stands wider in the lowlands that the pack knows of', () => {
    const lands = [{ at: [0, 0] as Meters, radius: 6000 }];
    const wet = (lowlands: typeof lands) =>
      places.filter((at) => floodAt(at, 1, lowlands) > 0).length;
    expect(wet(lands)).toBeGreaterThan(1.5 * wet([]));
  });
  it('is the same for coordinates as for meters', () => {
    const [x, y] = [350, -820];
    const at = unproject(
      anchor.point[0] + x / anchor.meters,
      anchor.point[1] + y / anchor.meters,
      0,
    );
    const flood: Flood = { level: 1, anchor, lowlands: [{ at: [300, -800], radius: 500 }] };
    expect(floodOverMap(flood)(...at)).toBeCloseTo(floodAt([x, y], 1, flood.lowlands), 6);
    expect(floodOverMap(undefined)(...at)).toBeLessThanOrEqual(0);
  });
});

describe('the water over a clogged drain', () => {
  const pond: Pond = { at: [40, 25], way: [1, 0], long: 7, deep: 0.2 };
  it('is deepest in its middle, longer than wide, and dry past its edge', () => {
    const deep = (x: number, y: number) => pondAt([40 + x, 25 + y], [pond]);
    expect(deep(0, 0)).toBeCloseTo(0.2);
    expect(deep(3, 0)).toBeGreaterThan(0.08);
    expect(deep(3, 0)).toBeLessThan(0.2);
    expect(deep(0, 5.5)).toBeLessThanOrEqual(0);
    expect(deep(5, 0)).toBeGreaterThan(deep(0, 5));
    for (const [x, y] of [[12, 0], [0, 12], [-300, 5]] as const) expect(deep(x, y)).toBeLessThanOrEqual(0); // prettier-ignore
    expect(pondAt([40, 25])).toBeLessThanOrEqual(0);
  });
  it('stands on the street where no flood does', () => {
    const at = unproject(anchor.point[0] + 40 / anchor.meters, anchor.point[1] + 25 / anchor.meters, 0); // prettier-ignore
    const dry: Flood = { level: 0, anchor, lowlands: [], ponds: [pond] };
    expect(floodOverMap(dry)(...at)).toBeCloseTo(0.2, 3);
    expect(floodOverMap({ ...dry, ponds: [] })(...at)).toBeLessThanOrEqual(0);
  });
});

describe('what the shaders are told', () => {
  const world = [2 ** 19 / 10, 2 ** 19 / 16, 0, 0] as [number, number, number, number];
  // Its first cell is some 9.6 km east of the anchor, past the wrap.
  world[2] = (anchor.point[0] + 9600 / anchor.meters) * world[0];
  world[3] = (anchor.point[1] - 300 / anchor.meters) * world[1];
  const floods = {
    source: '',
    lowlands: [
      { name: 'In view', at: [9700, -200], radius: 150 },
      { name: 'One wrap away', at: [9700 - SKY.wrap, -200], radius: 150 },
    ].map(({ at, ...land }) => ({
      ...land,
      at: unproject(
        anchor.point[0] + at[0]! / anchor.meters,
        anchor.point[1] + at[1]! / anchor.meters,
        0,
      ),
    })),
  };
  const flood: Flood = { level: 0.8, anchor, lowlands: lowlandsOf(floods, anchor) };
  const view = floodInView(flood, world, [200, 80]);

  it('is only of the low ground in view', () => expect(view.lowlands).toHaveLength(1));
  it('says the same depth, in the wrapped meters of the cells', () => {
    const { meterOrigin, meterStep } = skyGrid(anchor, world);
    for (const [col, row] of [
      [20, 10],
      [100, 40],
      [170, 70],
    ] as const) {
      const wrapped: Meters = [
        meterOrigin[0] + col * meterStep[0],
        meterOrigin[1] + row * meterStep[1],
      ];
      const really: Meters = [9600 + col * meterStep[0], -300 + row * meterStep[1]];
      expect(floodAt(wrapped, 0.8, view.lowlands)).toBeCloseTo(
        floodAt(really, 0.8, flood.lowlands),
        3,
      );
    }
  });
  it('is of the water over a clogged drain too, though there is no flood', () => {
    const pond: Pond = { at: [9640, -260], way: [0.8, 0.6], long: 6, deep: 0.2 };
    const far = { ...pond, at: [9000, -260] as const };
    const dry: Flood = { level: 0, anchor, lowlands: [], ponds: [far, pond] };
    const { ponds = [], ...rest } = floodInView(dry, world, [200, 80]);
    expect(ponds).toHaveLength(1);
    const { meterOrigin } = skyGrid(anchor, world);
    const moved = ([x, y]: Meters): Meters => [x - 9600 + meterOrigin[0], y + 300 + meterOrigin[1]];
    for (const at of [pond.at, [9643, -258], [9636, -263]] as Meters[])
      expect(pondAt(moved(at), ponds)).toBeCloseTo(pondAt(at, [pond]), 3);
    const told = floodUniforms({ ...rest, ponds });
    expect(told).toMatchObject({ u_flood: 0, u_pondCount: 1 });
    expect(told.u_ponds.slice(2, 4)).toEqual([0.8 / 6, 0.6 / 6]);
    expect(told.u_ponds).toHaveLength(floodUniforms(undefined).u_ponds.length);
    expect(told.u_pondDepths[0]).toBe(0.2);
  });
  it('is always as many numbers', () => {
    expect(floodUniforms(undefined).u_flood).toBe(0);
    const { u_lowlands, u_lowlandCount } = floodUniforms(view);
    expect(u_lowlandCount).toBe(1);
    expect(u_lowlands).toHaveLength(floodUniforms(undefined).u_lowlands.length);
  });
  it('is of the mud as soon as there is some, and for longer than there is water', () => {
    const { lowlands } = view;
    const mire = { peak: 0.8, age: 30 };
    expect(floodUniforms({ level: 0.8, lowlands, mire: { peak: 0.8, age: 0 } }).u_mire).toEqual([
      0, 0,
    ]);
    expect(floodUniforms({ level: 0.6, lowlands, mire }).u_mire).toEqual([0.8, 30]);
    expect(floodUniforms({ level: 0, lowlands, mire })).toMatchObject({
      u_flood: 0,
      u_mire: [0.8, 30],
      u_lowlandCount: 1,
    });
    expect(floodUniforms({ level: 0, lowlands })).toBe(floodUniforms(undefined));
  });
});

it('swells the river and the creeks only after rain that stays, and a long downpour does it', () => {
  expect(swellOf(0)).toBe(0);
  expect(swellOf(FLOOD.swells[0])).toBe(0);
  expect(swellOf(FLOOD.swells[1])).toBe(1);
  expect(swellOf(FLOOD.shower)).toBe(1);
});
