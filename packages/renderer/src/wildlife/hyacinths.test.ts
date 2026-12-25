import { describe, expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { marksAt } from '../touch/testing';
import { metersTo, tileOn, type Land } from './frog-testing';
import {
  awayFrom,
  clumpsOf,
  mean,
  play,
  riverOf,
  sceneOf,
  seen,
  STRAIGHT,
  type Seen,
  type Spot,
  type View,
} from './hyacinth-testing';
import { HYACINTHS, Hyacinths, rankOf, shareAt, sizeOf } from './hyacinths';
import type { Wild } from './scene';

const COURSE: Spot[] = [[-400, -20], [-20, -20], [10, -8], [22, 20], [22, 400]]; // prettier-ignore
/** One from the west that turns to the south in the middle of the view. */
const BEND = riverOf(COURSE);
/** How many of them show in a view so large, from so far off the edge that the whole of one is in it. */
const inside = ({ x, y }: Seen, [wide, high]: Spot, off: number) =>
  Math.abs(x) < wide / 2 - off && Math.abs(y) < high / 2 - off;

const SIZE = [120, 80] as const;
for (const [name, river] of [
  ['a straight river', STRAIGHT],
  ['one that bends', BEND],
] as const)
  it(`has as many on ${name} after six minutes, all over it, and nobody pops in or out`, () => {
    const scene = sceneOf(river);
    const them = new Hyacinths();
    const first = seen(them.update(scene));
    const frames = [first, ...play(them, scene, 360)];
    const counts = Array.from({ length: 6 }, (_, minute) =>
      mean(frames.slice(minute * 600, (minute + 1) * 600).map(({ length }) => length)),
    );
    // 120 m of river 30 m wide are 5 of them, and those at the edge.
    const usual = mean(counts);
    expect(usual).toBeGreaterThan(3);
    expect(usual).toBeLessThan(8);
    for (const count of counts) expect(Math.abs(count - usual)).toBeLessThan(3.5);
    expect(Math.min(...frames.map(({ length }) => length))).toBeGreaterThan(0);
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
    const away = all.map(({ x, y }) => (river === BEND ? awayFrom(COURSE, x, y) : Math.abs(y)));
    expect(Math.max(...away)).toBeLessThan(15.5);
    expect(away.filter((far) => far > 12).length / all.length).toBeLessThan(0.4);
    expect(away.filter((far) => far < 8).length / all.length).toBeGreaterThan(0.3);

    let [left, farthest] = [0, 0];
    const popped: Seen[] = [];
    for (let i = 1; i < frames.length; i++) {
      const [before, now] = [frames[i - 1]!, frames[i]!];
      const gone = before.filter(({ id }) => !now.some((one) => one.id === id));
      left += gone.length;
      for (const one of now) {
        const same = before.find(({ id }) => id === one.id);
        if (same) farthest = Math.max(farthest, Math.hypot(one.x - same.x, one.y - same.y));
        else gone.push(one);
      }
      popped.push(...gone.filter((one) => inside(one, SIZE, 3)));
    }
    // Nobody appears or goes but at the edge, and nobody jumps.
    expect(popped).toEqual([]);
    expect(farthest).toBeLessThan(1.5 / 10);
    // They were not the same ones all along.
    expect(left).toBeGreaterThan(3);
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
  expect(once.length).toBeGreaterThan(2);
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
  expect(counts.at(-1)!).toBeGreaterThan(counts[0]! + 2);
  // Back out again only the large ones are left; closer once more the small ones are still there.
  const small = before;
  const out = play(them, sceneOf(STRAIGHT, { ...views[0] }), 2, clock).at(-1)!;
  expect(out.length).toBeLessThan(small.length - 1);
  const back = play(them, sceneOf(STRAIGHT, { ...views[4] }), 2, clock + 2).at(-1)!;
  const known = new Set(small.map(({ id }) => id));
  expect(back.filter(({ id }) => known.has(id)).length).toBeGreaterThan(small.length - 2);
});

it('comes and goes with the zoom by growing and shrinking, never at once', () => {
  const them = new Hyacinths();
  /** How many characters of them are drawn. */
  const leaves = ({ touches = [] }: Wild, wide: number) =>
    marksAt(touches, 0, { wide, tall: 1.65 * wide }).length;
  const scene = sceneOf(STRAIGHT, { size: [240, 60] });
  const zoomed = (wide: number, clock: number) =>
    leaves(them.update({ ...scene, wide, tall: 1.65 * wide, clock }), wide);
  // From further off than they show, in to where they do, and back out.
  for (let i = 0; i < 10; i++) expect(zoomed(3, i / 60)).toBe(0);
  const grown = Array.from({ length: 90 }, (_, i) => zoomed(1.7, (10 + i) / 60));
  const most = grown.at(-1)!;
  expect(most).toBeGreaterThan(10);
  const gone = Array.from({ length: 90 }, (_, i) => zoomed(2.1, (100 + i) / 60));
  expect(grown[0]!).toBeLessThan(0.2 * most);
  expect(gone[0]!).toBeGreaterThan(0.4 * most);
  expect(gone.at(-1)).toBe(0);
  for (const all of [grown, gone])
    for (const [i, count] of all.slice(1).entries())
      expect(Math.abs(count - all[i]!)).toBeLessThan(0.5 * most);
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
  expect(count(1)).toBeGreaterThan(6);
  expect(count(1)).toBeLessThanOrEqual(HYACINTHS.most);
  expect(count(0.5)).toBeLessThanOrEqual(HYACINTHS.most / 2);
  expect(count(0)).toBe(0);
});

it('grows only on rivers: on no pond, canal or sea, and on none that is not on the map', () => {
  /** Whatever of them would show: they are drawn on water alone, and in the view. */
  const shown = ({ touches = [], seen: legend }: Wild, land: Land) =>
    [...(legend ?? [])].concat(
      touches.flatMap((touch) => {
        const [x, y] = metersTo(touch.at);
        return marksAt([touch], 0).flatMap(({ glyph, across, down }) => {
          const [east, south] = [x + across * 0.7, y + down * 0.7 * 1.65];
          const wet = land(east, south).startsWith('water') && Math.abs(east) < 60;
          return wet && Math.abs(south) < 40 ? [glyph] : [];
        });
      }) as never[],
    );
  const none = (river: typeof STRAIGHT) => {
    const them = new Hyacinths();
    const scene = sceneOf(river);
    for (let i = 0; i <= 200; i++)
      expect(shown(them.update({ ...scene, clock: i / 10 }), river.land)).toEqual([]);
  };
  // On a river they do.
  expect(shown(new Hyacinths().update(sceneOf(STRAIGHT)), STRAIGHT.land)).not.toEqual([]);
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
  // Then they spread where they would have been at once.
  for (let i = 3; i <= 15; i++) them.update({ ...scene, clock: i / 10 });
  const wild = them.update({ ...scene, clock: 1.6 });
  expect(wild.seen).toEqual(['hyacinths']);
  expect(seen(wild).length).toBe(seen(new Hyacinths().update(scene)).length);
  // While the next tiles load they float on.
  const later = seen(them.update({ ...scene, tiles: [...scene.tiles], clock: 1.7 }));
  expect(later.map(({ id }) => id)).toEqual(seen(wild).map(({ id }) => id));
  expect(them.update({ ...scene, wide: 3, clock: 1.8 })).toEqual({});
});

it('floats on where a tile was away for a moment, and goes where the river has', () => {
  const them = new Hyacinths();
  const scene = sceneOf(STRAIGHT);
  const before = seen(them.update(scene)).map(({ id }) => id);
  const without = { ...scene, tiles: [] };
  play(them, without, 0.6);
  const after = play(them, scene, 1.5, 0.6)
    .at(-1)!
    .map(({ id }) => id);
  expect(after).toEqual(before);
  expect(clumpsOf(them).every(({ grown }) => grown === 1)).toBe(true);
  expect(play(them, without, 3, 2.1).at(-1)).toEqual([]);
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

it('is mostly small, and from far off only the mats are told', () => {
  const { mats, sizes, least, far } = HYACINTHS;
  const all = Array.from({ length: 101 }, (_, i) => sizeOf(i / 100));
  expect(all.filter((size) => size >= sizes.mats[1]).length).toBe(100 * mats);
  for (const [i, size] of all.slice(1).entries()) expect(size).toBeLessThanOrEqual(all[i]!);
  for (const [i, size] of all.entries()) expect(rankOf(size)).toBeCloseTo(i / 100, 5);
  expect(shareAt(0.28)).toBe(1);
  expect(shareAt(far + 0.01)).toBe(0);
  // Whatever shows is some characters long.
  for (const wide of [0.6, 0.9, 1.2, 1.6, far]) {
    expect(shareAt(wide)).toBeGreaterThan(0);
    expect(sizeOf(shareAt(wide)) / wide).toBeGreaterThan(least - 0.01);
  }
  expect(shareAt(1.7)).toBeLessThan(mats);
});

it('is no wider than a narrow river lets it be', () => {
  const stream = {
    ...STRAIGHT,
    land: ((_, y) => (Math.abs(y) < 5 ? 'water_river' : 'grass')) as Land,
  };
  const them = new Hyacinths();
  const scene = sceneOf(stream, { size: [300, 60], wide: 0.4 });
  const frames = [seen(them.update(scene)), ...play(them, scene, 200, 0, 5)];
  expect(frames.at(-1)!.length).toBeGreaterThan(0);
  for (const { size } of clumpsOf(them)) expect(size).toBeLessThan(HYACINTHS.narrow * 10 + 0.6);
  expect(Math.max(...frames.flat().map(({ y }) => Math.abs(y)))).toBeLessThan(5);
});

describe('while rain from the mountain comes down', () => {
  const washed = (them: Hyacinths) => clumpsOf(them).filter((clump) => clump.washed);
  it('carries branches and foam among them, faster than on other days, and then no more', () => {
    const them = new Hyacinths();
    const scene = sceneOf(STRAIGHT);
    const far = (frames: Seen[][]) => {
      const steps = frames.slice(1).flatMap((frame, i) =>
        frame.flatMap(({ id, x }) => {
          const was = frames[i]!.find((one) => one.id === id);
          return was ? [x - was.x] : [];
        }),
      );
      return mean(steps);
    };
    const calm = play(them, scene, 60);
    expect(washed(them)).toEqual([]);
    const wild = play(them, { ...scene, rush: 1 }, 60, 60);
    expect(new Set(washed(them).map((clump) => clump.washed))).toEqual(new Set(['branch', 'foam']));
    expect(washed(them).length).toBeGreaterThan(5);
    expect(far(wild)).toBeGreaterThan(2 * far(calm));
    const branches = washed(them).filter((clump) => clump.washed === 'branch').length;
    // The foam dissolves, and the branches go by, but for one that is caught at a bank.
    play(them, scene, 15, 120);
    expect(washed(them).filter((clump) => clump.washed === 'foam')).toEqual([]);
    play(them, scene, 600, 135, 2);
    expect(washed(them).length).toBeLessThanOrEqual(branches / 3);
  });
  it('takes them back up the river while the tide does, and others come in where they left', () => {
    const them = new Hyacinths();
    const scene = sceneOf(STRAIGHT);
    const steps = (frames: Seen[][]) =>
      frames.slice(1).flatMap((frame, i) =>
        frame.flatMap(({ id, x, y }) => {
          const was = frames[i]!.find((one) => one.id === id);
          return was ? [{ east: x - was.x, y }] : [];
        }),
      );
    play(them, { ...scene, current: () => 0.45 }, 20);
    const known = new Set(clumpsOf(them).map(({ id }) => id));
    const back = play(them, { ...scene, current: () => -0.4 }, 300, 20);
    // Once they have come round with it.
    const late = steps(back.slice(200));
    expect(mean(late.map(({ east }) => east))).toBeLessThan(-0.01);
    expect(Math.max(...late.map(({ y }) => Math.abs(y)))).toBeLessThan(15.5);
    expect(mean(back.slice(-600).map(({ length }) => length))).toBeGreaterThan(2);
    expect(clumpsOf(them).some(({ id }) => !known.has(id))).toBe(true);
    // Still water carries none of them anywhere.
    const still = play(them, { ...scene, current: () => 0 }, 60, 320);
    expect(Math.abs(mean(steps(still.slice(200)).map(({ east }) => east)))).toBeLessThan(0.003);
  });
  it('brings some of both up in the middle of the view, for whoever has just come', () => {
    const them = new Hyacinths();
    const scene = { ...sceneOf(STRAIGHT), rush: 1 };
    // Those from the edge of the view are no further than this by then.
    const far = 14 * 4 * 0.6;
    const middle = new Set<string>();
    for (const frame of play(them, scene, 14))
      for (const { id, x } of frame) {
        const { washed: as } = clumpsOf(them).find((clump) => clump.id === id) ?? {};
        if (as && x > -60 - HYACINTHS.margin + far) middle.add(as);
      }
    expect(middle).toEqual(new Set(['branch', 'foam']));
  });
  it('tells the legend of water hyacinths, not of what else floats there', () => {
    const them = new Hyacinths();
    const scene = { ...sceneOf(STRAIGHT), rush: 1 };
    play(them, scene, 60);
    for (const clump of clumpsOf(them)) clump.washed ??= 'foam';
    expect(them.update({ ...scene, clock: 60.1 }).seen).toBeUndefined();
  });
});
