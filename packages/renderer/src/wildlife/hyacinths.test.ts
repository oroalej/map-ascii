import { expect, it } from 'vitest';
import type { RenderClass } from '../classes';
import { LifeLine } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { marksAt } from '../touch/testing';
import { metersTo, placeAt, sceneOn, tileOn, type Land } from './frog-testing';
import { HYACINTHS, Hyacinths, shareAt, sizeOf } from './hyacinths';
import type { Wild, WildScene } from './scene';

type Spot = readonly [number, number];
type View = NonNullable<Parameters<typeof sceneOn>[1]>;
/** How far a place is from a line, m. */
const awayFrom = (points: readonly Spot[], x: number, y: number) =>
  Math.min(
    ...points.slice(1).map(([bx, by], i) => {
      const [ax, ay] = points[i]!;
      const [dx, dy] = [bx - ax, by - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const t = Math.min(1, Math.max(0, along));
      return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    }),
  );
/** A river 30 m wide along `points`, with grass on its banks. */
const riverOf = (points: readonly Spot[], as: RenderClass = 'water_river') => ({
  tiles: [tileOn({ lines: [{ kind: LifeLine.river, points }] })],
  land: ((x, y) => (awayFrom(points, x, y) < 15 ? as : 'grass')) as Land,
});
/** One to the east, and one from the west that turns to the south in the middle of the view. */
const STRAIGHT = riverOf([[-400, 0], [400, 0]]); // prettier-ignore
const BEND = riverOf([[-400, -20], [-20, -20], [10, -8], [22, 20], [22, 400]]); // prettier-ignore
// The first one is asked for so often that it is worth a shortcut.
STRAIGHT.land = (_, y) => (Math.abs(y) < 15 ? 'water_river' : 'grass');
const sceneOf = ({ land, tiles }: typeof STRAIGHT, view: View = {}) =>
  sceneOn(land, { tiles, ...view });

type Seen = { id: number; x: number; y: number };
const seen = ({ touches = [] }: Wild): Seen[] =>
  touches.map(({ id, at }) => {
    const [x, y] = metersTo(at);
    return { id, x, y };
  });
/** Plays `seconds` from `start` on, so many frames in each, and returns who is seen in every frame. */
const play = (
  them: Hyacinths,
  scene: WildScene,
  seconds: number,
  start = 0,
  frames = 10,
  agents: (clock: number) => VisibleAgent[] = () => [],
) =>
  Array.from({ length: Math.round(seconds * frames) }, (_, i) => {
    const clock = start + (i + 1) / frames;
    return seen(them.update({ ...scene, clock, agents: agents(clock) }));
  });
/** How many of them show in a view so large, from so far off the edge that the whole of one is in it. */
const inside = ({ x, y }: Seen, [wide, high]: Spot, off: number) =>
  Math.abs(x) < wide / 2 - off && Math.abs(y) < high / 2 - off;
const mean = (all: readonly number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;

const SIZE = [120, 80] as const;
for (const [name, river] of [
  ['a straight river', STRAIGHT],
  ['one that bends', BEND],
] as const)
  it(`has as many on ${name} after ten minutes, all over it, and nobody pops in or out`, () => {
    const scene = sceneOf(river);
    const them = new Hyacinths();
    const first = seen(them.update(scene));
    const frames = [first, ...play(them, scene, 600)];
    const counts = Array.from({ length: 10 }, (_, minute) =>
      mean(frames.slice(minute * 600, (minute + 1) * 600).map(({ length }) => length)),
    );
    // 120 m of river 30 m wide are 8 of them, less those too small to show here.
    const usual = mean(counts);
    expect(usual).toBeGreaterThan(4);
    expect(usual).toBeLessThan(10);
    for (const count of counts) expect(Math.abs(count - usual)).toBeLessThan(2.6);
    expect(Math.max(...frames.map(({ length }) => length))).toBeLessThanOrEqual(HYACINTHS.most);

    // Every part of the river has its share of them all the while: none gathers them.
    const parts = new Map<string, number>();
    for (const frame of frames)
      for (const { x, y } of frame) {
        const part = `${Math.floor((x + 60) / 30)},${river === BEND ? Math.floor((y + 40) / 40) : 0}`;
        parts.set(part, (parts.get(part) ?? 0) + 1 / frames.length);
      }
    expect(Math.max(...parts.values())).toBeLessThan(3.5);
    // By the banks as in the middle, but there it is slower and some are caught.
    const all = frames.flat();
    const away = all.map(({ x, y }) => {
      const points: Spot[] =
        river === BEND
          ? [[-400, -20], [-20, -20], [10, -8], [22, 20], [22, 400]]
          : [[-400, 0], [400, 0]]; // prettier-ignore
      return awayFrom(points, x, y);
    });
    expect(Math.max(...away)).toBeLessThan(15.5);
    expect(away.filter((far) => far > 12).length / all.length).toBeLessThan(0.4);
    expect(away.filter((far) => far < 8).length / all.length).toBeGreaterThan(0.3);

    let left = 0;
    for (let i = 1; i < frames.length; i++) {
      const [before, now] = [frames[i - 1]!, frames[i]!];
      for (const one of now) {
        const same = before.find(({ id }) => id === one.id);
        // Nobody appears but at the edge, and nobody jumps.
        if (!same) expect(inside(one, SIZE, 3)).toBe(false);
        else expect(Math.hypot(one.x - same.x, one.y - same.y)).toBeLessThan(1.5 / 10);
      }
      for (const one of before)
        if (!now.some(({ id }) => id === one.id)) {
          expect(inside(one, SIZE, 3)).toBe(false);
          left++;
        }
    }
    // They were not the same ones all along.
    expect(left).toBeGreaterThan(8);
    // Nor on top of each other.
    const last = frames.at(-1)!;
    for (const [i, a] of last.entries())
      for (const b of last.slice(0, i))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.6);
  });

it('starts with the same ones at the same place, under way already, and afresh after a jump', () => {
  const scene = sceneOf(STRAIGHT);
  const them = new Hyacinths();
  const [once, again] = [seen(them.update(scene)), seen(new Hyacinths().update(scene))];
  expect(once.length).toBeGreaterThan(3);
  expect(once).toEqual(again);
  const [later] = play(them, scene, 0.1);
  for (const { id, x } of once)
    if (Math.abs(x) < 55) expect(later!.find((one) => one.id === id)!.x).toBeGreaterThanOrEqual(x);
  play(them, scene, 60);
  const places = (all: readonly Seen[]) => all.map(({ x, y }) => [x.toFixed(2), y.toFixed(2)]);
  expect(places(seen(them.update({ ...scene, clock: 5000 })))).toEqual(places(once));
  // Held, the clock stands still, and so do they.
  const held = seen(them.update({ ...scene, clock: 5000, time: 9 }));
  expect(places(held)).toEqual(places(once));
});

it('lets the river go by as the map moves, with the same ones on it', () => {
  const them = new Hyacinths();
  let frame = seen(them.update(sceneOf(STRAIGHT)));
  let clock = 0;
  const counts: number[] = [];
  /** Pans on to so many m, at 40 m/s. */
  const pan = (from: number, to: number) => {
    for (let i = 1; i <= Math.abs(to - from) / 4; i++) {
      const middle = from + 4 * i * Math.sign(to - from);
      const before = frame;
      frame = seen(them.update(sceneOf(STRAIGHT, { middle: [middle, 0], clock: (clock += 0.1) })));
      counts.push(frame.length);
      for (const one of frame) {
        const same = before.find(({ id }) => id === one.id);
        if (same) expect(Math.hypot(one.x - same.x, one.y - same.y)).toBeLessThan(0.12);
        // New ones come with their ground, over the edge.
        else expect(Math.abs(one.x - middle)).toBeGreaterThan(50);
      }
    }
  };
  pan(0, 200);
  pan(200, 0);
  pan(0, 100);
  pan(100, 0);
  expect(Math.min(...counts)).toBeGreaterThan(1);
  expect(Math.max(...counts)).toBeLessThanOrEqual(HYACINTHS.most);
  expect(mean(counts.slice(-25))).toBeGreaterThan(3);
});

it('shows more to those who come closer, and the rest where they were', () => {
  const them = new Hyacinths();
  const views = [1.8, 1.4, 1, 0.7, 0.5].map((wide): View => ({ wide, size: [240, 60] }));
  let clock = 0;
  let before = seen(them.update(sceneOf(STRAIGHT, views[0])));
  const counts = [before.length];
  for (const view of views.slice(1)) {
    const now = seen(them.update(sceneOf(STRAIGHT, { ...view, clock: (clock += 0.05) })));
    for (const one of before) {
      const same = now.find(({ id }) => id === one.id);
      expect(same).toBeDefined();
      expect(Math.hypot(one.x - same!.x, one.y - same!.y)).toBeLessThan(0.05);
    }
    // The small ones grow into view.
    before = play(them, sceneOf(STRAIGHT, view), 2, clock).at(-1)!;
    clock += 2;
    counts.push(before.length);
  }
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts.at(-1)!).toBeGreaterThan(counts[0]! + 3);
  // Back out again only the large ones are left; closer once more the small ones are still there.
  const small = before;
  const out = play(them, sceneOf(STRAIGHT, { ...views[0] }), 2, clock).at(-1)!;
  expect(out.length).toBeLessThan(small.length - 2);
  const back = play(them, sceneOf(STRAIGHT, { ...views[4] }), 2, clock + 2).at(-1)!;
  const known = new Set(small.map(({ id }) => id));
  expect(back.filter(({ id }) => known.has(id)).length).toBeGreaterThan(small.length - 2);
});

it('stays small in number on a wide river, and smaller where the map is to be calm', () => {
  const sea: typeof STRAIGHT = {
    ...STRAIGHT,
    land: (_, y) => (Math.abs(y) < 38 ? 'water_river' : 'grass'),
  };
  const count = (crowd: number, view: View = {}) => {
    const them = new Hyacinths();
    const scene = sceneOf(sea, { size: [300, 120], wide: 0.7, crowd, ...view });
    them.update(scene);
    return Math.max(...play(them, scene, 60).map(({ length }) => length));
  };
  expect(count(1)).toBeGreaterThan(8);
  expect(count(1)).toBeLessThanOrEqual(HYACINTHS.most);
  expect(count(0.5)).toBeLessThanOrEqual(HYACINTHS.most / 2);
  expect(count(0)).toBe(0);
});

it('grows only on rivers: on no pond, canal or sea, and on none that is not on the map', () => {
  const none = (river: typeof STRAIGHT) => {
    const them = new Hyacinths();
    const scene = sceneOf(river);
    expect(them.update(scene)).toEqual({});
    expect(play(them, scene, 20).flat()).toEqual([]);
  };
  const pond: Land = (x, y) => (Math.hypot(x, y) < 30 ? 'water_river' : 'grass');
  none({ land: pond, tiles: [] });
  // The river goes by behind some trees.
  none({ land: pond, tiles: [tileOn({ lines: [{ kind: LifeLine.river, points: [[-200, 44], [200, 44]] }] })] }); // prettier-ignore
  none({ ...STRAIGHT, tiles: [tileOn({ lines: [{ kind: LifeLine.canal, points: [[-200, 0], [200, 0]] }] })] }); // prettier-ignore
  none(riverOf([[-400, 0], [400, 0]], 'water_sea')); // prettier-ignore
  // Dry land where a river was, in another year.
  none({ ...STRAIGHT, land: () => 'grass' });
});

it('waits for the river to load, and for a map close enough to tell them', () => {
  const them = new Hyacinths();
  const scene = sceneOf(STRAIGHT);
  expect(them.update({ ...scene, tiles: [], read: undefined })).toEqual({});
  expect(them.update({ ...scene, tiles: [], clock: 0.1 })).toEqual({});
  expect(them.update({ ...scene, read: undefined, clock: 0.2 }).seen).toBeUndefined();
  // Then they are there, as they would have been at once.
  const wild = them.update({ ...scene, clock: 0.3 });
  expect(wild.seen).toEqual(['hyacinths']);
  expect(seen(wild).length).toBe(seen(new Hyacinths().update(scene)).length);
  // While the next tiles load they float on.
  const later = seen(them.update({ ...scene, tiles: [...scene.tiles], clock: 0.4 }));
  expect(later.map(({ id }) => id)).toEqual(seen(wild).map(({ id }) => id));
  expect(them.update({ ...scene, wide: 2.2, clock: 0.5 })).toEqual({});
});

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
  expect(under.length).toBeGreaterThan(2);
  for (const way of under) {
    // 14 m at a third of a m/s or more, sideways no further than otherwise.
    const below = way.filter(({ x }) => Math.abs(x) < 7);
    expect(below.length / 10).toBeLessThan(75);
    expect(Math.abs(below.at(-1)!.y - below[0]!.y)).toBeLessThan(6);
  }
});

it('lies on the water, under the boats, and says so to the legend while one is on it', () => {
  const them = new Hyacinths();
  const { touches, seen: legend, added, changed } = them.update(sceneOf(STRAIGHT));
  expect(legend).toEqual(['hyacinths']);
  expect([added, changed]).toEqual([undefined, undefined]);
  for (const touch of touches!) {
    expect(touch).toMatchObject({ layer: 'water', glides: true, under: true, seconds: Infinity });
    const marks = marksAt([touch], 0);
    expect(marks.length).toBeGreaterThan(0);
    // It is held together by its first stroke, which is in the middle of it.
    expect(Math.max(...marks.map(({ across }) => Math.abs(across)))).toBeLessThan(5);
  }
  expect(new Set(touches!.map(({ id }) => id)).size).toBe(touches!.length);
});

it('goes aside for a boat, and off from a click', () => {
  const scene = sceneOf(STRAIGHT);
  const start = seen(new Hyacinths().update(scene)).filter(({ x }) => Math.abs(x) < 40);
  const one = start[0]!;
  const [lng, lat] = placeAt(one.x + 3, one.y + 0.4);
  const boat = {
    ...{ kind: 'boat', vehicle: 'banca', lng, lat, flap: 0 },
    ...{ ahead: placeAt(one.x + 2, one.y + 0.4), wake: 0.5 },
  } as VisibleAgent;
  const calm = new Hyacinths();
  const met = new Hyacinths();
  const hit = new Hyacinths();
  for (const them of [calm, met, hit]) them.update(scene);
  hit.poke(placeAt(one.x, one.y - 1));
  const at = (all: Seen[][]) => all.at(-1)!.find(({ id }) => id === one.id)!;
  const [a, b, c] = [
    at(play(calm, scene, 1)),
    at(play(met, scene, 1, 0, 10, () => [boat])),
    at(play(hit, scene, 1)),
  ];
  // North of the boat, further north; south of the click, further south.
  expect(b.y).toBeLessThan(a.y - 0.3);
  expect(c.y).toBeGreaterThan(a.y + 0.3);
});

it('is mostly small, and from far off only the mats are told', () => {
  const sizes = Array.from({ length: 101 }, (_, i) => sizeOf(i / 100));
  expect([sizes[0], sizes[100]]).toEqual([4.5, 0.8]);
  expect(sizes.filter((size) => size > 2.01).length).toBe(14);
  for (const [i, size] of sizes.slice(1).entries()) expect(size).toBeLessThanOrEqual(sizes[i]!);
  expect(shareAt(0.28)).toBe(1);
  expect(shareAt(1.8)).toBe(HYACINTHS.mats);
  expect(shareAt(2)).toBe(0);
  expect(shareAt(1)).toBeGreaterThan(shareAt(1.4));
});
