import { expect, it } from 'vitest';
import type { TreeThere } from '../species';
import { Strain, STRAIN, treeOf } from './strain';
import { groundFrom } from './testing';

const M = 1 / 111_320;
const now = { leaves: 1, flowers: 0, turning: 0, lately: 0 } as unknown as TreeThere['now'];
const oak = (seed = 1, east = 0) => ({
  ...{ at: [east * M, 0] as const, radius: 4, seed, mapped: true },
});
/** What each of so many clicks on it does, one a second. */
const clicks = (strain: Strain, tree: ReturnType<typeof oak>, count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => strain.click(tree, from + 1000 * i)?.does);

it('gives way after three to five clicks, by the tree, and creaks just before', () => {
  const held = Array.from({ length: 40 }, (_, seed) => {
    const all = clicks(new Strain(), oak(seed), STRAIN.holds[1]);
    const breaks = all.indexOf('breaks');
    expect(all.indexOf('creaks')).toBe(breaks - 1);
    expect(all.slice(0, breaks - 1).every((one) => !one)).toBe(true);
    // The same tree always holds as long.
    expect(clicks(new Strain(), oak(seed), STRAIN.holds[1])).toEqual(all);
    return breaks + 1;
  });
  expect(new Set(held)).toEqual(new Set([3, 4, 5]));
});

it('holds longer once it has lost one, and forgets the clicks after a while', () => {
  const strain = new Strain();
  const all = clicks(strain, oak(), 20);
  const [first, second] = all.flatMap((does, i) => (does === 'breaks' ? [i] : []));
  expect(second! - first!).toBe(first! + 1 + STRAIN.longer);
  const rested = new Strain();
  for (let i = 0; i < 12; i++) expect(rested.click(oak(), i * (STRAIN.rests + 1))).toBeUndefined();
});

it('counts each tree by itself, and clicks close together in a wood as one', () => {
  const strain = new Strain();
  for (let i = 0; i < 8; i++) expect(strain.click(oak(i, 5 * i), i)).toBeUndefined();
  const wood = (east: number) => ({ ...oak(east, east), mapped: false });
  const woods = new Strain();
  const does = [0, 1, 2, 1, 0].map((east) => woods.click(wood(east), 0)?.does);
  expect(does).toContain('breaks');
});

it('knows a palm, a bare tree, one too small and bamboo', () => {
  const ground = groundFrom(['ttttt', 'ttttt', 'ttttt', 'ttttt', 'ttttt']);
  const stands = { at: [M, 0] as const, radius: 3, high: 9, palm: false };
  const tree = (over: Partial<TreeThere> = {}) =>
    treeOf(ground, { seed: 5, named: false, now, stands, ...over });
  expect(tree()).toEqual({ at: [M, 0], radius: 3, seed: 5, mapped: true });
  expect(tree({ stands: { ...stands, palm: true } })).toMatchObject({ palm: true, dry: true });
  expect(tree({ now: { ...now, leaves: 0.1 } })).toMatchObject({ dry: true });
  expect(tree({ now: { ...now, leaves: 0.1, flowers: 1 } })).not.toHaveProperty('dry');
  expect(tree({ stands: { ...stands, radius: 0.5 } })).toBeUndefined();
  expect(tree({ bamboo: true })).toBeUndefined();
  // One of a wood has no record: it is as large as it looks from where it was clicked.
  const wild = treeOf(ground, { seed: 0, named: false, now })!;
  expect(wild).toMatchObject({ mapped: false });
  expect(wild.radius).toBeGreaterThan(STRAIN.least);
});
