import { expect, it } from 'vitest';
import { DUST_INKS } from '../life/dust';
import { sample } from '../life/exhaust';
import { EVERGREEN } from '../life/year';
import { letter } from '../shaders/drawings';
import { cityTrees, treeAt } from '../species';
import { groundFrom, marksAt, sceneOf } from './testing';
import type { Touch, TouchScene } from './touches';
import { shakeTree } from './tree';

/** A crown so many meters across, on a lawn; the click is on its middle. */
const crown = (radius: number) =>
  Array.from({ length: 41 }, (_, y) =>
    Array.from({ length: 41 }, (_, x) => (Math.hypot(x - 20, y - 20) < radius ? 't' : 'g')).join(
      '',
    ),
  );
const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919);
const AGES = Array.from({ length: 45 }, (_, i) => i * 0.1);

const click = (radius: number, seed: number, more: Partial<TouchScene> = {}) =>
  shakeTree(
    groundFrom(crown(radius)),
    sceneOf({ zoom: 19.6, chance: (tag) => sample(seed, tag, 0), ...more }),
  )!.touches;
/** The most leaves, and birds, there are at once. */
const most = (touches: readonly Touch[], birds = false) =>
  Math.max(
    ...[0.4, 0.8, 1.2, 1.6].map(
      (age) => marksAt(touches, age).filter(({ glyph }) => (glyph === 'v') === birds).length,
    ),
  );
const mean = (counts: readonly number[]) => counts.reduce((sum, n) => sum + n, 0) / counts.length;

it('shakes the tree back and forth, less and less, and then lets it be', () => {
  const [{ shake, seconds, layer }] = click(4, 1) as [Touch];
  expect(layer).toBe('over');
  const lean = Array.from({ length: 141 }, (_, i) => shake!(i / 100));
  expect(Math.abs(lean[0]!)).toBe(1);
  // A few swings a second, so the drawn frames can show them.
  const turns = lean.filter((at, i) => i && at < 0 !== lean[i - 1]! < 0).length;
  expect(turns).toBeGreaterThanOrEqual(5);
  expect(turns).toBeLessThanOrEqual(9);
  const hard = (from: number) => Math.max(...lean.slice(from, from + 40).map(Math.abs));
  expect(hard(0)).toBeGreaterThan(hard(40));
  expect(hard(40)).toBeGreaterThan(hard(80));
  expect(Math.abs(shake!(seconds))).toBe(0);
});

it('drops a fruit off some trees, and none off bamboo', () => {
  const fruits = (tree: TouchScene['tree']) =>
    SEEDS.filter((seed) =>
      marksAt(click(4, seed, { tree }), 2.2).some(({ glyph }) => glyph === 'o'),
    ).length;
  const tree = {
    seed: 1,
    named: true,
    now: { flowers: 0, leaves: 1, turning: 0, lately: 1, before: 1 },
  };
  expect(fruits(tree)).toBeGreaterThan(0);
  expect(fruits(tree)).toBeLessThan(0.3 * SEEDS.length);
  expect(fruits({ ...tree, bamboo: true })).toBe(0);
});

it('lets leaves flutter down to the rim: fewer from a small crown, and with each click', () => {
  const leaves = (radius: number, again = 0) =>
    mean(SEEDS.map((seed) => most(click(radius, seed, { again }))));
  expect(leaves(4)).toBeGreaterThan(9);
  expect(leaves(4)).toBeLessThan(19);
  expect(leaves(1.5)).toBeLessThan(0.75 * leaves(4));
  expect(leaves(4, 1)).toBeLessThan(0.8 * leaves(4));
  expect(leaves(4, 3)).toBeLessThan(0.8 * leaves(4, 1));
  // They come to lie below the click, in a crescent, and downwind of there.
  const lain = (more: Partial<TouchScene> = {}) =>
    SEEDS.flatMap((seed) =>
      marksAt(click(4, seed, more), 2.7).filter(({ glyph }) => glyph === ','),
    );
  expect(mean(lain().map(({ down }) => down))).toBeGreaterThan(1);
  for (const { across, down } of lain())
    expect(Math.hypot(across * 0.7, down * 1.26)).toBeGreaterThan(3);
  const wind = { from: 270, dir: [1, 0], strength: 1 } as const;
  expect(mean(lain({ wind }).map(({ across }) => across))).toBeGreaterThan(
    mean(lain().map(({ across }) => across)) + 0.5,
  );
});

it('shakes a short shower off a wet tree, less with each click, and none off a dry one', () => {
  const water = (touches: readonly Touch[]) =>
    AGES.map((age) => marksAt(touches, age).filter(({ color }) => color === 0xc9e6ff).length);
  const all = (more: Partial<TouchScene>, radius = 4) =>
    mean(SEEDS.map((seed) => Math.max(...water(click(radius, seed, more)))));
  expect(all({})).toBe(0);
  expect(all({ drips: 1 })).toBeGreaterThan(12);
  expect(all({ drips: 0.4 })).toBeLessThan(0.7 * all({ drips: 1 }));
  expect(all({ drips: 1, again: 1 })).toBeLessThan(0.7 * all({ drips: 1 }));
  expect(all({ drips: 1 }, 1.2)).toBeLessThan(0.7 * all({ drips: 1 }));
  // Over while the leaves still come down.
  expect(
    water(click(4, 1, { drips: 1 }))
      .slice(16)
      .some(Boolean),
  ).toBe(false);
});

it('flushes a few birds from some trees, the first time only', () => {
  const flocks = SEEDS.map((seed) => most(click(4, seed), true)).filter(Boolean);
  expect(flocks.length / SEEDS.length).toBeGreaterThan(0.25);
  expect(flocks.length / SEEDS.length).toBeLessThan(0.55);
  expect(Math.min(...flocks)).toBeGreaterThanOrEqual(2);
  expect(Math.max(...flocks)).toBeLessThanOrEqual(4);
  expect(Math.max(...SEEDS.map((seed) => most(click(4, seed, { again: 1 }), true)))).toBe(0);
});

it('drops a fruit now and then, which falls, bounces and rolls until it lies', () => {
  const dropping = SEEDS.map((seed) => click(4, seed)).filter((touches) =>
    marksAt(touches, 0.5).some(({ glyph }) => glyph === 'o'),
  );
  expect(dropping.length).toBeGreaterThan(0);
  expect(dropping.length).toBeLessThan(SEEDS.length / 4);
  const at = (age: number) => marksAt(dropping[0]!, age).find(({ glyph }) => glyph === 'o')!;
  expect(at(0.7).down).toBeGreaterThan(at(0.35).down);
  expect(at(0.9).down).toBeLessThan(at(1.2).down);
  expect(at(1.9).across).not.toBe(at(1.15).across);
  expect(at(2.4).across).toBe(at(2.1).across);
});

it('is over in its time, in characters the map can print', () => {
  for (const seed of SEEDS) {
    const touches = click(4, seed);
    const glyphs = AGES.flatMap((age) => marksAt(touches, age).map(({ glyph }) => glyph));
    for (const glyph of new Set(glyphs)) expect(() => letter(glyph)).not.toThrow();
    const falling = touches[1]!;
    expect(marksAt([{ ...falling, seconds: 99 }], falling.seconds + 0.001)).toEqual([]);
  }
});

it('throws the petals or the leaves the tree has just then', () => {
  const [RED, RUST, LIME] = [0xff4a1f, 0xe8532a, 0x74ff24];
  const kind = {
    name: 'Fire tree',
    from: 1,
    to: 1.4,
    flowers: RED,
    carpet: 0.5,
    turning: RUST,
    young: LIME,
  };
  const tree = (flowers: number, leaves: number, turning: number, more = {}, lately = leaves) => ({
    tree: { seed: 77, named: true, kind, now: { flowers, leaves, turning, lately, before: 1 }, ...more }, // prettier-ignore
  });
  /** How many of the falling ones are of a color, and how many fall at all. */
  const falling = (more: Partial<TouchScene>, color: number) => {
    const marks = SEEDS.flatMap((seed) => marksAt(click(4, seed, more), 0.9)).filter(({ glyph }) => glyph !== 'v'); // prettier-ignore
    return [marks.filter((mark) => mark.color === color).length / marks.length, marks.length];
  };
  expect(falling(tree(1, 1, 0), RED)[0]).toBeGreaterThan(0.6);
  expect(falling(tree(0, 1, 0), RED)[0]).toBe(0);
  expect(falling(tree(0, 1, 0.9), RUST)[0]).toBeGreaterThan(0.6);
  // New leaves are as bright as they were on it.
  expect(falling(tree(0, 1, 0, {}, 0.2), LIME)[0]).toBeGreaterThan(0.6);
  expect(falling(tree(0, 1, 0), LIME)[0]).toBe(0);
  expect(falling(tree(0, 0.1, 0), RED)[1]).toBeLessThan(0.6 * falling(tree(0, 1, 0), RED)[1]!);
  // One of no kind in a city that names some never flowers; where none are named, some do.
  const petals = (more: Partial<TouchScene>) =>
    SEEDS.flatMap((seed) => marksAt(click(4, seed, more), 0.9)).filter(({ glyph }) => glyph === '+').length; // prettier-ignore
  expect(petals(tree(0, 1, 0, { kind: undefined }))).toBe(0);
  expect(petals(tree(0, 1, 0, { kind: undefined, named: false }))).toBeGreaterThan(0);
  // A wood has no tree of its own to ask (species.ts `treeAt`).
  const wood = (city: ReturnType<typeof cityTrees>) => ({ tree: treeAt([], [0, 0], city, EVERGREEN) }); // prettier-ignore
  const narra = { name: 'Narra', source: 'test', look: 'dome', share: 0.5 } as const;
  expect(petals(wood(cityTrees({ mix: {}, source: 'test', kinds: [narra] })))).toBe(0);
  expect(petals(wood(cityTrees()))).toBeGreaterThan(0);
  expect(petals({})).toBeGreaterThan(0);
});

it('shakes the dust off a tree by a dirt road: less with each click, and none off a clean one', () => {
  const now = { flowers: 0, leaves: 1, turning: 0, lately: 1, before: 1 };
  const tree = { seed: 77, named: false, now, dusty: 1 };
  const TAN = DUST_INKS.map((ink) => (ink >> 16) / (ink & 255));
  const grains = (more: Partial<TouchScene>) =>
    mean(
      SEEDS.map(
        (seed) =>
          marksAt(click(4, seed, more), 0.8).filter(({ color }) =>
            TAN.some((hue) => Math.abs((color >> 16) / (color & 255) - hue) < 0.03),
          ).length,
      ),
    );
  expect(grains({ tree, dust: 1 })).toBeGreaterThan(8);
  expect(grains({ tree, dust: 1, again: 1 })).toBeLessThan(0.8 * grains({ tree, dust: 1 }));
  for (const none of [{ tree }, { tree, dust: 0 }, { tree: { ...tree, dusty: 0 }, dust: 1 }])
    expect(grains(none)).toBeLessThan(1);
});

it('lets go of as many leaves as at first when a bough gives way', () => {
  const [spent, creaking] = [undefined, true].map((creaks) =>
    mean(SEEDS.map((seed) => most(click(5, seed, { again: 3, ...(creaks && { creaks }) })))),
  );
  expect(creaking!).toBeGreaterThan(2 * spent!);
  const reply = (more: Partial<TouchScene>) =>
    shakeTree(groundFrom(crown(4)), sceneOf({ zoom: 19.6, ...more }))!.reply;
  expect(reply({ creaks: true })).toMatchObject({ kind: 'crown', creaks: true });
  expect(reply({})).not.toHaveProperty('creaks');
});
