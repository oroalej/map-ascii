import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES, type CraftType } from '../life/vehicles';
import { placeAt, type Land } from './frog-testing';
import { CAUGHT } from './hyacinth-drift';
import { clumpsOf, mean, play, sceneOf, seen, STRAIGHT, type Seen } from './hyacinth-testing';
import { Hyacinths } from './hyacinths';

it('goes under a bridge and comes out on its other side, without a stop', () => {
  // A street of 14 m over the river, and nothing else is known there.
  const land: Land = (x, y) =>
    Math.abs(x) < 7 ? (Math.abs(x) < 5 ? 'road_mid' : 'building') : STRAIGHT.land(x, y);
  const scene = sceneOf({ ...STRAIGHT, land });
  const them = new Hyacinths();
  const frames = [seen(them.update(scene)), ...play(them, scene, 240)];
  const ways = new Map<number, Seen[]>();
  for (const one of frames.flat()) ways.set(one.id, [...(ways.get(one.id) ?? []), one]);
  const under = [...ways.values()].filter((way) => way[0]!.x < -7 && way.at(-1)!.x > 7);
  expect(under.length).toBeGreaterThan(1);
  for (const way of under) {
    // 14 m at a third of a m/s or more, sideways no further than otherwise.
    const below = way.filter(({ x }) => Math.abs(x) < 7);
    expect(below.length / 10).toBeLessThan(75);
    expect(Math.abs(below.at(-1)!.y - below[0]!.y)).toBeLessThan(6);
  }
});

it('goes off from a click, and is not thrown by many', () => {
  const scene = sceneOf(STRAIGHT);
  const one = seen(new Hyacinths().update(scene)).filter(({ x }) => Math.abs(x) < 40)[0]!;
  const [calm, once, often] = [0, 1, 12].map((clicks) => {
    const them = new Hyacinths();
    them.update(scene);
    for (let i = 0; i < clicks; i++) {
      const at = clumpsOf(them).find(({ id }) => id === one.id)!;
      them.poke(placeAt(at.x, at.y - 1));
      them.update({ ...scene, clock: (i + 1) / 20 });
    }
    return play(them, scene, 1, 0.6)
      .at(-1)!
      .find(({ id }) => id === one.id)!;
  });
  expect(once!.y).toBeGreaterThan(calm!.y + 0.3);
  expect(often!.y).toBeLessThan(calm!.y + 3);
});

/** What floats or lies on the water at a place, heading west unless it lies still. */
const craft = (vehicle: CraftType, x: number, y: number, wake?: number) =>
  ({
    ...{ kind: 'boat', vehicle, lng: placeAt(x, y)[0], lat: placeAt(x, y)[1], flap: 0 },
    ...{ ahead: placeAt(x - 1, y), ...(wake && { wake }) },
  }) as VisibleAgent;
/** How much of a clump, taken as round and a bit smaller than it is long, is under a boat, m. */
const under = (one: Seen & { size: number }, x: number, y: number, vehicle: CraftType) => {
  const { length, width } = VEHICLES[vehicle];
  const spine = Math.max(0, (length - width) / 2);
  const along = Math.max(-spine, Math.min(spine, one.x - x));
  return width / 2 + 0.38 * one.size - Math.hypot(one.x - x - along, one.y - y);
};

for (const [vehicle, speed] of [
  ['motorboat', 2.5],
  ['baroto', 0.85],
] as const)
  it(`makes way for a ${vehicle}, softly, and closes again behind it, never on the bank`, () => {
    const scene = sceneOf(STRAIGHT, { size: [200, 60] });
    let [covered, ashore, fastest, sharpest] = [0, 0, 0, 0];
    /** How far each was moved out of its way at most, and how far it still is 25 s later. */
    const [pushed, later]: [number[], number[]] = [[], []];
    const boat = (clock: number) => 105 - speed * clock;
    const seconds = 200 / speed + 10;
    const calm = new Hyacinths();
    calm.update(scene);
    const alone = play(calm, scene, seconds);
    // On its way up the river in the middle of it, and by each of the banks.
    for (const y of [0, -9, 9]) {
      const them = new Hyacinths();
      let before: Seen[] = seen(them.update(scene));
      const met = play(them, scene, seconds, 0, 10, (clock) => [
        craft(vehicle, boat(clock), y, speed / 2.5),
      ]);
      const speeds = new Map<number, number>();
      const off = new Map<number, number[]>();
      met.forEach((frame, i) => {
        const x = boat((i + 1) / 10);
        for (const one of frame) {
          covered = Math.max(covered, under(one, x, y, vehicle));
          ashore = Math.max(ashore, Math.abs(one.y) + 0.3 * one.size - 15);
          const was = before.find(({ id }) => id === one.id);
          if (!was) continue;
          const now = (one.y - was.y) * 10;
          fastest = Math.max(fastest, Math.abs(now));
          sharpest = Math.max(sharpest, Math.abs(now - (speeds.get(one.id) ?? now)));
          speeds.set(one.id, now);
          const same = alone[i]!.find(({ id }) => id === one.id);
          if (!same) continue;
          if (!off.has(one.id)) off.set(one.id, []);
          off.get(one.id)!.push(Math.abs(one.y - same.y));
        }
        before = frame;
      });
      for (const all of off.values()) {
        const most = Math.max(...all);
        const after = all[all.indexOf(most) + 25 * 10];
        if (most < 1 || after === undefined) continue;
        pushed.push(most);
        later.push(after);
      }
    }
    // But where a large one is squeezed between a boat and the bank there is less room than that.
    expect(covered).toBeLessThan(0.6);
    // Most of each stays on the water.
    expect(ashore).toBeLessThan(0.6);
    // They get under way within a moment, not at once, and are not thrown.
    expect(fastest).toBeLessThan(2.2);
    expect(sharpest).toBeLessThan(1);
    expect(pushed.length).toBeGreaterThan(3);
    expect(mean(pushed)).toBeGreaterThan(1.5);
    expect(mean(later)).toBeLessThan(0.6 * mean(pushed));
  });

it('floats round a boat at anchor and a carabao that bathes, and never lies on them', () => {
  const scene = sceneOf(STRAIGHT);
  const lie = [
    ['baroto', -30, 4],
    ['carabao', 10, -11],
    ['carabao', 12, -8.5],
    ['banca', 35, 0],
  ] as const;
  const agents = lie.map(([vehicle, x, y]) => craft(vehicle, x, y));
  const them = new Hyacinths();
  const first = seen(them.update({ ...scene, agents }));
  expect(first.length).toBeGreaterThan(1);
  const frames = play(them, scene, 400, 0, 10, () => agents);
  const passed = new Set<number>();
  let covered = 0;
  for (const one of frames.flat()) {
    if (one.x > 45) passed.add(one.id);
    for (const [vehicle, x, y] of lie) covered = Math.max(covered, under(one, x, y, vehicle));
  }
  expect(covered).toBeLessThan(0.3);
  // They do not pile up against them either.
  expect(passed.size).toBeGreaterThan(4);
});

it('gets to a bank when it is its turn, lies there for a while, and comes loose again', () => {
  const scene = sceneOf(STRAIGHT, { size: [400, 60] });
  const them = new Hyacinths();
  them.update(scene);
  // Those that drift by not far from a bank, and stay in the view for long enough.
  const ones = clumpsOf(them).filter(
    ({ caught, room, x }) => !caught && Math.min(...room) < CAUGHT.from && Math.abs(x) < 130,
  );
  expect(ones.length).toBeGreaterThan(1);
  const before = ones.map(({ y }) => 15 - Math.abs(y));
  expect(Math.max(...before)).toBeGreaterThan(3.5);
  for (const one of ones) one.until = 0;
  const [stops, goes] = [ones.map(() => Infinity), ones.map(() => Infinity)];
  for (let i = 1; i < 130 * 5; i++) {
    them.update({ ...scene, clock: i / 5 });
    ones.forEach((one, at) => {
      if (one.caught) stops[at] = Math.min(stops[at]!, i / 5);
      else if (stops[at]! < i / 5) goes[at] = Math.min(goes[at]!, i / 5);
      if (!one.caught) return;
      expect(Math.hypot(one.vx, one.vy)).toBeLessThan(0.6);
      expect(15 - Math.abs(one.y)).toBeLessThan(0.45 * one.size + 1);
    });
  }
  ones.forEach((_, at) => {
    expect(stops[at]).toBeLessThan(CAUGHT.from / CAUGHT.speed + 10);
    expect(goes[at]! - stops[at]!).toBeGreaterThan(CAUGHT.stays[0] - 2);
    expect(goes[at]! - stops[at]!).toBeLessThan(CAUGHT.stays[1] + 2);
  });
});
