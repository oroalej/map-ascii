import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { project } from '../camera';
import { metersPerCssPx } from '../grid';
import { LifeBuilder } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { left as tile } from '../life/testing/continuity';
import { insidePolygon, metersPerUnit, tileToLngLat, type TilePoint } from '../raster/tile-space';
import type { Touch } from '../touch/touches';
import { neighborsOf, OutageCrowd, type OutageScene } from './people';
import type { Outage } from './outage';
import { sequenceOf } from './sequence';

/** The lamp, and the ground around it in meters east and south. */
const MIDDLE = 2048;
const lamp = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { to, from } = localMetricProjection(lamp);
const at = (x: number, y: number) => from([x, -y]);
const metersOf = ([lng, lat]: readonly [number, number]): TilePoint => {
  const [x, y] = to([lng, lat]);
  return { x, y: -y };
};

/** A square block of 160 m round the lamp, that went dark at 10 s. */
const START = 10_000;
const outage = (back?: number, storm = false): Outage => {
  const size = 80,
    step = 2 / metersPerCssPx({ lng: lamp[0], lat: lamp[1], zoom: 0 });
  const [x, y] = project(...lamp, 0);
  const block = {
    west: x - (size / 2) * step,
    north: y - (size / 2) * step,
    step,
    size,
    order: new Uint8Array(size * size).fill(100),
    far: 110,
  };
  const sequence = sequenceOf(block, []);
  return {
    id: 3,
    lamp,
    block,
    sequence: () => sequence,
    since: START,
    ...(back !== undefined && { back }),
    ...(storm && { fault: { at: lamp, since: START } }),
  };
};
/** Seconds after the lights went out. */
const s = (seconds: number) => START + seconds * 1000;

type Ring = readonly (readonly [number, number])[];
const box = (x: number, y: number, w: number, h: number): Ring => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const town = (houses: readonly Ring[], ponds: readonly Ring[] = []) => {
  const builder = new LifeBuilder();
  const meters = metersPerUnit(tile);
  const add = (ring: Ring, water: boolean) =>
    builder.area(
      'blocked',
      [ring.map(([x, y]) => ({ x: MIDDLE + x / meters, y: MIDDLE + y / meters }))],
      water,
    );
  for (const ring of houses) add(ring, false);
  for (const ring of ponds) add(ring, true);
  return [{ tile, life: builder.finish() }];
};
/** Three houses in a row to the north of the lamp. */
const ROW = [box(-20, -20, 8, 8), box(-4, -20, 8, 8), box(12, -20, 8, 8)];

const crowdOf = (
  tiles: OutageScene['tiles'] = [],
  minutes = 20 * 60,
  { storm = false, daylight = 0 } = {},
) => {
  const feel = vi.fn(),
    bubbles: Touch[] = [];
  const crowd = new OutageCrowd(outage(undefined, storm), feel, (bubble) => bubbles.push(bubble));
  const join = (agents: VisibleAgent[], now: number, back?: number, rain = 0) =>
    crowd.join(agents, outage(back, storm), { now, rain, daylight, minutes, tiles })!;
  /** Over somebody's head, and over the houses. */
  const [heads, homes] = ['door', 'home'].map(
    (over) => () => bubbles.filter(({ key }) => key!.startsWith(over)),
  );
  return { crowd, feel, bubbles, heads: heads!, homes: homes!, join };
};
const person = (i: number, x: number, over: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [lng, lat] = at(x, 0);
  return { kind: 'person', lng, lat, ahead: at(x + 1, 0), flap: 0, inspectionId: 100 + i, ...over };
};
const lit = (agents: readonly VisibleAgent[]) =>
  agents.filter(({ candle, torch }) => candle || torch).map(({ inspectionId }) => inspectionId);

it('gives none to whoever directs the traffic', () => {
  const { join } = crowdOf();
  const look = { paint: 0, lateral: 0, back: 0, flap: 0 };
  const people = [{ ...look, figure: 'adult', kind: 'enforcer' } as const];
  const agents = Array.from({ length: 20 }, (_, i) => person(i, i - 10, { people }));
  expect(join(agents, s(6))).toEqual(agents);
});

it('puts a light in the hands of some, and leaves everyone in their place', () => {
  const { join } = crowdOf();
  const passers = Array.from({ length: 20 }, (_, i) => person(i, i - 10));
  const others = [
    person(20, 0, { vehicle: 'cart' }),
    person(21, 0, { event: true }),
    person(22, 0, { aboard: true }),
    person(23, 0, { kind: 'dog' }),
    // Out of the block, where there is light.
    ...Array.from({ length: 12 }, (_, i) => person(24 + i, 200)),
  ];
  const agents = [...passers, ...others];
  expect(join(agents, s(0.5))).toEqual(agents);
  const early = lit(join(agents, s(2.5)));
  const dark = join(agents, s(6));
  // One by one, and of twenty about half.
  expect(lit(dark).length).toBeGreaterThan(early.length);
  expect(lit(dark).length).toBeGreaterThan(5);
  expect(lit(dark).length).toBeLessThan(15);
  expect(dark.some(({ candle }) => candle) && dark.some(({ torch }) => torch)).toBe(true);
  expect(dark.map(({ inspectionId }) => inspectionId)).toEqual(
    agents.map(({ inspectionId }) => inspectionId),
  );
  expect(dark.slice(20)).toEqual(others);
  expect(lit(agents)).toEqual([]);
  // They keep it where there is light, and in the rain it is no candle.
  const gone = join(passers.map((_, i) => person(i, 200 + i)), s(20), undefined, 1); // prettier-ignore
  expect(lit(gone)).toEqual(lit(dark));
  expect(gone.some(({ candle }) => candle)).toBe(false);
  // With the power back they put it out, one by one.
  const back = s(30);
  expect(lit(join(agents, back + 1000, back))).toEqual(lit(dark));
  expect(lit(join(agents, back + 4000, back)).length).toBeLessThan(lit(dark).length);
  expect(lit(join(agents, back + 7000, back))).toEqual([]);
});

it('never has so many lights that the street is bright again', () => {
  const agents = Array.from({ length: 90 }, (_, i) => person(i, (i % 60) - 30));
  expect(lit(crowdOf().join(agents, s(6)))).toHaveLength(16);
});

it('asks those nearby how they take it, once each way', () => {
  const { feel, join } = crowdOf();
  join([], s(0.2));
  expect(feel).not.toHaveBeenCalled();
  for (const after of [0.4, 1, 5]) join([], s(after));
  const dismay = ['sideeye', 'confused', 'impatient', 'scared'];
  expect(feel.mock.calls).toEqual([[lamp, dismay, 60, 5, undefined]]);
  const back = s(30);
  join([], back + 300, back);
  expect(feel).toHaveBeenCalledTimes(1);
  for (const after of [700, 2000]) join([], back + after, back);
  // Now one of them says so, too.
  expect(feel.mock.calls.slice(1)).toEqual([[lamp, ['party', 'happy', 'cheers'], 90, 8, 'power']]);
});

it('finds doors in the outer walls of houses near the lamp, where there is room to stand', () => {
  // With a pond before its nearest wall, the next one is in its notch.
  const angled: Ring = [[6, 6], [12, 6], [12, 14], [22, 14], [22, 24], [6, 24]]; // prettier-ignore
  // Wall to wall with the next one, whose far side is all it has.
  const [near, behind] = [box(-30, -10, 8, 8), box(-38, -10, 8, 8)];
  const houses = [angled, near, behind];
  const none = [box(-2, 8, 3, 3), box(-10, 25, 40, 15), box(60, 0, 8, 8)];
  const doors = neighborsOf(
    outage(),
    town([...houses, ...none], [box(5, 0, 8, 5), box(-22, -12, 6, 12)]),
    1200,
  );
  expect(doors).toHaveLength(3);
  for (const { door, out } of doors) {
    const off = (meters: number) =>
      metersOf([door[0] + out[0] * meters, door[1] + out[1] * meters]);
    const inside = (p: TilePoint) =>
      houses.findIndex((ring) => insidePolygon([ring.map(([x, y]) => ({ x, y }))], p));
    expect(inside(off(-1.2))).not.toBe(-1);
    expect(inside(off(0.1))).toBe(-1);
    expect(inside(off(1.6))).toBe(-1);
    // Not into the water either.
    const { x, y } = off(1.6);
    expect(x > -22 && x < -16 && y > -12 && y < 0).toBe(false);
  }
  const first = metersOf(doors[0]!.door);
  expect([first.x, first.y].map(Math.round)).toEqual([12, 10]);
});

it('takes six of the nearest houses at most, only two at night, and none outside the block', () => {
  const street = Array.from({ length: 9 }, (_, i) => box(-36 + 8 * i, -20, 8, 8));
  const doors = (minutes: number) => neighborsOf(outage(), town(street), minutes);
  expect(doors(20 * 60)).toHaveLength(6);
  expect(doors(23.5 * 60)).toHaveLength(2);
  expect(doors(2 * 60)).toEqual(doors(23.5 * 60));
  const dark = outage();
  dark.block.order.fill(0);
  expect(neighborsOf(dark, town(street), 1200)).toEqual([]);
});

it('has neighbors come out, wave when the power is back, and go in again', () => {
  const { heads, join } = crowdOf(town(ROW));
  const passer = person(0, 5);
  const out = (now: number, back?: number) => {
    const [first, ...rest] = join([passer], now, back);
    expect(first!.inspectionId).toBe(100);
    return rest;
  };
  /** How far north of the lamp's street they are, m; their walls are at 12. */
  const north = (agents: VisibleAgent[]) => agents.map(({ lng, lat }) => -metersOf([lng, lat]).y);
  expect(out(s(1.9))).toEqual([]);
  // Out of the house: what is still under its roof isn't seen.
  const steps = Array.from({ length: 30 }, (_, i) => north(out(s(2 + i * 0.2)))).flat();
  expect(Math.max(...steps)).toBeGreaterThan(12.5);
  const there = out(s(9));
  expect(there).toHaveLength(3);
  for (const y of north(there)) expect(y).toBeCloseTo(12 - 1.6, 1);
  for (const agent of there) {
    expect(agent.inspectionId).toBeUndefined();
    expect(agent.drawSeed).toBeLessThan(0);
    expect(!!agent.candle !== !!agent.torch).toBe(true);
  }
  expect(heads().map(({ bubble }) => bubble!.mood)).toHaveLength(3);
  const back = s(20);
  const waving = out(back + 1000, back);
  expect(waving.map(({ people }) => people![0]!.pose)).toEqual(['hail', 'hail', 'hail']);
  expect(heads().slice(3).map(({ bubble }) => bubble!.mood).sort()).toEqual(['cheers', 'happy', 'party']); // prettier-ignore
  /** Whether they face the house. */
  const homeward = (agents: VisibleAgent[]) => agents.map(({ lat, ahead }) => ahead![1] > lat);
  expect(homeward(there)).toEqual([false, false, false]);
  expect(new Set(homeward(out(back + 6200, back)))).toEqual(new Set([true]));
  // Each in the place of what they said before.
  expect(new Set(heads().map(({ key }) => key)).size).toBe(3);
  // They turn round, and are through the wall again before it is over.
  for (const y of north(out(back + 8000, back))) expect(y).toBeGreaterThan(12 - 0.6);
  expect(join([passer], back + 9000, back)).toBeUndefined();
});

it('leaves them at home when the power is back at once, and wakes few at night', () => {
  const quick = crowdOf(town(ROW));
  quick.join([], s(1.6));
  for (const after of [2, 4, 6, 8]) expect(quick.join([], s(after), s(1.9))).toEqual([]);
  const night = crowdOf(town(ROW), 60);
  for (const after of [2, 9]) night.join([], s(after));
  expect(night.heads().map(({ bubble }) => bubble!.mood)).toEqual(['sleepy', 'sleepy']);
});

it('shows a candle or a flashlight over one house after another, while it is dark', () => {
  /** Four rows of ten houses, 14 m apart. */
  const houses = Array.from({ length: 40 }, (_, i) => box(-70 + 14 * (i % 10), -60 + 14 * Math.floor(i / 10), 8, 8)); // prettier-ignore
  const { homes, join } = crowdOf(town(houses));
  for (let after = 0; after < 60; after += 0.25) join([], s(after));
  const shown = homes();
  expect(shown.length).toBeGreaterThan(8);
  expect(shown.length).toBeLessThan(28);
  // One of every three is a flashlight.
  const moods = shown.map(({ bubble }) => bubble!.mood);
  for (let at = 0; at + 3 <= moods.length; at += 3)
    expect(moods.slice(at, at + 3).sort()).toEqual(['candlelit', 'candlelit', 'torch']);
  // Each over another house, in its middle.
  expect(new Set(shown.map(({ at }) => at.join())).size).toBe(shown.length);
  for (const spot of shown) {
    const { x, y } = metersOf(spot.at);
    expect(houses.some(([corner]) => { const [west, north] = corner!; return Math.hypot(x - west - 4, y - north - 4) < 0.2; })).toBe(true); // prettier-ignore
  }
  // None once the light comes back.
  for (let after = 60; after < 66; after += 0.25) join([], s(after), s(60));
  expect(homes()).toHaveLength(shown.length);
});

it('shows none by day, in a storm’s dark or where nobody lives, and few late at night', () => {
  const shown = (...how: Parameters<typeof crowdOf>) => {
    const { homes, join } = crowdOf(...how);
    for (let after = 0; after < 40; after += 0.25) join([], s(after));
    return homes().length;
  };
  const evening = 20 * 60;
  expect(shown(town(ROW), evening, { daylight: 1 })).toBe(0);
  expect(shown(town(ROW), evening, { storm: true })).toBe(0);
  expect(shown()).toBe(0);
  expect(shown(town(ROW), 60)).toBeLessThan(shown(town(ROW), evening));
});

it('is over at once when the brownout is called off', () => {
  const { crowd, join } = crowdOf(town(ROW));
  const scene = { now: s(10), rain: 0, daylight: 0, minutes: 1200, tiles: [] };
  expect(join([person(0, 0)], s(9)).length).toBeGreaterThan(1);
  expect(crowd.join([person(0, 0)], undefined, scene)).toBeUndefined();
  // But not once the power is back, when nobody asks for it any more.
  const after = crowdOf(town(ROW));
  after.join([], s(9));
  after.join([], s(10), s(10));
  expect(after.crowd.join([], undefined, { ...scene, now: s(11) })).toHaveLength(3);
});

it('is no news to those who are only looked at a minute later', () => {
  const { feel, join } = crowdOf(town(ROW));
  join([], s(60));
  expect(feel).not.toHaveBeenCalled();
  join([], s(61), s(60));
  expect(feel).toHaveBeenCalledOnce();
});

describe('a storm took the power', () => {
  it('has the neighbors look for a while, and come out again when the light is back', () => {
    const { bubbles, join } = crowdOf(town(ROW), 20 * 60, { storm: true });
    const out = (now: number, back?: number) => join([], now, back, 1);
    expect(out(s(15))).toHaveLength(3);
    // Half a minute later they are in, however long the crew takes.
    for (const later of [40, 90]) expect(out(s(later))).toEqual([]);
    const back = s(100);
    expect(out(back + 5000, back).map(({ people }) => people![0]!.pose)).toEqual(['hail', 'hail', 'hail']); // prettier-ignore
    expect(bubbles.slice(3).map(({ bubble }) => bubble!.mood).sort()).toEqual(['cheers', 'happy', 'party']); // prettier-ignore
    // Under their roofs by the time it is over.
    for (const { lng, lat } of out(back + 11_500, back))
      expect(-metersOf([lng, lat]).y).toBeGreaterThan(12.5);
    expect(out(back + 11_600, back)).toBeUndefined();
  });

  it('never has them jump from one place to another, whenever the light comes back', () => {
    for (const again of [16, 24, 28, 31, 34]) {
      const { join } = crowdOf(town(ROW), 20 * 60, { storm: true });
      const back = s(again);
      const was = new Map<number, number>();
      for (let now = s(0); now < back + 11_000; now += 100)
        for (const { drawSeed, lng, lat } of join([], now, now < back ? undefined : back)) {
          const north = -metersOf([lng, lat]).y;
          // Under their own roof nobody sees them.
          expect(Math.abs(north - (was.get(drawSeed!) ?? 13.2))).toBeLessThan(0.25);
          was.set(drawSeed!, north);
        }
      expect(was.size).toBe(3);
    }
  });

  it('brings more of them out all over the neighborhood, few of them at night', () => {
    const dark = outage(undefined, true);
    const { block } = dark;
    // Three times as wide, with the lamp in its middle.
    const off = block.size * block.step;
    dark.block = {
      ...block,
      step: 3 * block.step,
      west: block.west - off,
      north: block.north - off,
    };
    const houses = Array.from({ length: 400 }, (_, i) =>
      box(-232 + 24 * (i % 20), -232 + 24 * Math.floor(i / 20), 8, 8),
    );
    const doors = (minutes: number, of = dark) =>
      neighborsOf(of, town(houses), minutes).map(({ door }) => metersOf(door));
    const all = doors(20 * 60);
    expect(all).toHaveLength(20);
    const [near, far] = [all.slice(0, 6), all.slice(6)];
    for (const { x, y } of near) expect(Math.hypot(x, y)).toBeLessThan(45);
    for (const one of far)
      for (const other of all)
        if (other !== one) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(40);
    for (const side of [-1, 1])
      expect([far.some(({ x }) => side * x > 100), far.some(({ y }) => side * y > 100)]).toEqual([
        true,
        true,
      ]);
    expect(doors(2 * 60)).toHaveLength(7);
    // A visitor's own brownout has only those beside the lamp.
    expect(doors(20 * 60, { ...dark, fault: undefined })).toEqual(near);
  });

  it('has nobody come out right beside the wire that is down', () => {
    const dark = outage(undefined, true);
    const street = town(Array.from({ length: 6 }, (_, i) => box(-28 + 9 * i, 4, 8, 5)));
    const doors = () => neighborsOf(dark, street, 1200).map(({ door, out }) => metersOf([door[0] + 1.6 * out[0], door[1] + 1.6 * out[1]])); // prettier-ignore
    const reach = ({ x, y }: TilePoint, from: number, to: number) =>
      Math.hypot(x - Math.min(to, Math.max(from, x)), y);
    expect(doors().some((spot) => reach(spot, 2, 14) < 5)).toBe(true);
    // It lies to the east.
    const way = Array.from({ length: 13 }, (_, i) => [2 + i, 0] as const);
    dark.fault!.wire = { toward: [1, 0], way, length: 12, street: 3 };
    expect(doors().length).toBeGreaterThan(3);
    for (const spot of doors()) expect(reach(spot, 0, 14)).toBeGreaterThan(5.9);
  });

  it('gives nobody a light by day', () => {
    const { crowd, join } = crowdOf(town(ROW), 12 * 60, { storm: true, daylight: 1 });
    const agents = Array.from({ length: 20 }, (_, i) => person(i, i));
    const there = join(agents, s(10));
    expect(there).toHaveLength(23);
    expect([lit(there), crowd.lights]).toEqual([[], false]);
  });

  it('has others light one once those who had them are gone', () => {
    const people = (from: number) => Array.from({ length: 60 }, (_, i) => person(from + i, i));
    for (const [storm, lights] of [
      [true, 16],
      [false, 0],
    ] as const) {
      const { crowd, join } = crowdOf([], 20 * 60, { storm });
      expect(lit(join(people(0), s(6)))).toHaveLength(16);
      join(people(100), s(20));
      expect(lit(join(people(100), s(21)))).toHaveLength(lights);
      expect(crowd.lights).toBe(true);
    }
  });
});
