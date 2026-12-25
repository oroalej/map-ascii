import { expect, it } from 'vitest';
import { cityTrees } from '../species';
import { marksAt } from '../touch/testing';
import { METERS_PER_DEGREE } from '@atlas/shared';
import { HERE, metersTo, placeAt } from './frog-testing';
import { sceneOf, STRAIGHT, type View } from './hyacinth-testing';
import { grown, yearOf } from './orchard-testing';
import { raftArt } from './raft-look';
import { Rafts, RAFTS } from './rafts';
import type { Riverway, WildScene } from './scene';

const year = { source: 'test' };
const months = new Array<number>(12).fill(1);
const species = cityTrees({
  ...year,
  mix: { dome: 1 },
  kinds: [
    {
      ...{ ...year, name: 'Fire tree', look: 'dome', share: 1 },
      flowers: { color: '#ff5a2a', months, carpet: 1 },
    },
  ],
});
const wind = { dir: [1, 0], strength: 0.6 } as WildScene['wind'] & object;
/** Three trees by the left bank of a river that flows to the east, 30 m wide. */
const trees = grown([-60, -18, 5, 0], [-40, -18, 5, 0], [-15, -18, 5, 0]);
const sceneIn = (
  { flowers = 0, sheds = 0 }: { flowers?: number; sheds?: number },
  more: View = {},
): WildScene => {
  const now = { flowers, leaves: 1, turning: 0, lately: 1, before: 1 };
  const all = { ...yearOf(), kinds: [now, now, now], sheds };
  return sceneOf(STRAIGHT, { size: [200, 80], trees: [trees], species, year: all, wind, crowd: 1, ...more }); // prettier-ignore
};
const play = (them: Rafts, scene: WildScene, seconds: number, from = 0) =>
  Array.from({ length: seconds * 5 }, (_, i) =>
    them.update({ ...scene, clock: from + (i + 1) / 5, time: from + (i + 1) / 5 }),
  );
const placesOf = ({ touches = [] }: ReturnType<Rafts['update']>) =>
  touches.map(({ id, at }) => ({ id, at: metersTo(at) }));

it('sends petals down the river from trees in flower beside it, and has some there at first sight', () => {
  const frames = play(new Rafts(), sceneIn({ flowers: 1 }), 40);
  const first = placesOf(frames[1]!);
  expect(first.length).toBeGreaterThan(2);
  expect(frames[1]!.seen).toEqual(['rafts']);
  for (const frame of frames)
    for (const { at } of placesOf(frame)) expect(Math.abs(at[1])).toBeLessThan(15);
  const last = placesOf(frames.at(-1)!);
  const moved = first.flatMap(({ id, at }) => {
    const now = last.find((one) => one.id === id);
    return now ? [now.at[0] - at[0]] : [];
  });
  expect(Math.max(...moved)).toBeGreaterThan(6);
  expect(last.length).toBeLessThanOrEqual(RAFTS.most.petals);
});

it('has none where nothing flowers or falls, from afar, or from trees in the woods', () => {
  expect(play(new Rafts(), sceneIn({}), 5).at(-1)!.touches).toBeUndefined();
  const flowers = sceneIn({ flowers: 1 });
  expect(play(new Rafts(), { ...flowers, wide: 2.2 }, 5).at(-1)!.touches).toBeUndefined();
  const far = { ...flowers, trees: [grown([-40, -50, 5, 0])] };
  expect(play(new Rafts(), far, 5).at(-1)!.touches).toBeUndefined();
});

it('brings some from trees farther up than the view, down any river, and none against the current', () => {
  const step = (x: number) => ({
    ...{ at: placeAt(x, 0), east: 1, south: 0, along: x + 200, left: 15, right: 15, share: 0 },
  });
  const ways = [
    { seed: 7, start: 0, steps: Array.from({ length: 45 }, (_, i) => step(9 * i - 200)) },
  ];
  const rivers = { ways, posts: [], bridges: [], jams: [] } as unknown as Riverway;
  const scene = { ...sceneIn({ flowers: 1 }), trees: [], rivers };
  const frames = play(new Rafts(), scene, 100).map(placesOf);
  expect(frames[1]!.length).toBeGreaterThan(0);
  const known = new Set(frames[1]!.map(({ id }) => id));
  const later = frames.flatMap((frame) =>
    frame.filter(({ id }) => !known.has(id) && known.add(id)),
  );
  expect(later.length).toBeGreaterThan(1);
  for (const { at } of later) expect(at[0]).toBeLessThan(-70);
  // Also on a river that comes from far away, and on one that is only known a little later.
  const long = [{ ...ways[0]!, start: -900, steps: Array.from({ length: 160 }, (_, i) => step(9 * i - 1200)) }]; // prettier-ignore
  const them = new Rafts();
  them.update({ ...scene, rivers: { ...rivers, ways: [] }, clock: 0.2 });
  const late = play(them, { ...scene, rivers: { ...rivers, ways: long } }, 5, 0.2);
  expect(placesOf(late.at(-1)!).length).toBeGreaterThan(1);
  // Leaves only while it blows.
  const falls = { ...sceneIn({ sheds: 1 }), trees: [], rivers };
  expect(play(new Rafts(), falls, 3).at(-1)!.touches?.length).toBeGreaterThan(0);
  const still = { ...falls, wind: { dir: [1, 0], strength: 0.1 } } as unknown as WildScene;
  expect(play(new Rafts(), still, 60).flatMap(({ touches = [] }) => touches)).toEqual([]);
});

it('draws petals in the color of the tree, and old leaves in lines along the river', () => {
  const drawn = (scene: WildScene) => {
    const { touches = [] } = play(new Rafts(), scene, 3).at(-1)!;
    const marks = marksAt(touches.slice(0, 1), 0, { wide: 0.3, tall: 0.5 });
    const span = (all: readonly number[]) => Math.max(...all) - Math.min(...all);
    return {
      colors: [...new Set(marks.map(({ color }) => color))],
      spans: [
        0.3 * span(marks.map(({ across }) => across)),
        0.5 * span(marks.map(({ down }) => down)),
      ],
    };
  };
  const petals = drawn(sceneIn({ flowers: 1 }));
  expect(petals.colors.length).toBeGreaterThan(0);
  for (const color of petals.colors) expect(color >> 16).toBeGreaterThan((color & 255) + 60);
  const leaves = drawn(sceneIn({ sheds: 1 }));
  expect(leaves.spans[0]).toBeGreaterThan(3 * leaves.spans[1]!);
});

it('holds some of them up before a post of a bridge, and lets them go on', () => {
  const at: [number, number] = [HERE[0], HERE[1]];
  const posts = [-9, -6, -3, 0, 3, 6, 9].map((south, i) => ({
    ...{ east: 1, south: 0, deck: 3, share: 1, seed: i, went: 0 },
    at: [at[0], at[1] - south / METERS_PER_DEGREE] as const,
  }));
  const rivers = { ways: [], bridges: [], jams: [], posts } as unknown as Riverway;
  const scene = { ...sceneIn({ flowers: 1 }), rivers };
  const frames = play(new Rafts(), scene, 100).map(placesOf);
  let [held, past] = [0, 0];
  frames.slice(10).forEach((frame, i) => {
    for (const { id, at } of frame) {
      const before = frames[i]!.find((one) => one.id === id);
      if (!before) continue;
      if (at[0] > -12 && at[0] < 0 && at[0] - before.at[0] < 0.05) held++;
      if (at[0] > 6) past++;
    }
  });
  expect(held).toBeGreaterThan(20);
  expect(past).toBeGreaterThan(20);
});

it('draws every raft in one piece, whichever way it lies and however small', () => {
  for (const of of ['petals', 'leaves'] as const)
    for (const cols of [2, 4, 12, 24])
      for (let way = 0; way < 16; way++) {
        const art = raftArt({ of, shape: way % 5, cols, way }, of === 'petals' ? 5 : 12);
        const wide = art[0]![0].length;
        for (const [glyphs, roles] of art) {
          expect(glyphs).toHaveLength(wide);
          expect(roles).toHaveLength(wide);
        }
        expect(art.some(([glyphs]) => glyphs.trim())).toBe(true);
      }
});
