import { describe, expect, it } from 'vitest';
import { crownTree, packTrees } from '../raster/tree-records';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { growthAt, type Tilt } from '../tilt';
import { nameOf } from '../touch';
import { crownGround, Parting, PARTING, type PartingScene } from './parting';

const tile = { z: 16, x: 55_247, y: 30_252 };
const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
const unit = metersPerUnit(tile);
const NARROW = 11,
  WIDE = 22;
const mesh = {
  trees: {
    records: packTrees([
      [1000, 1000, 30, 8, NARROW, 0],
      [1040, 1000, 60, 12, WIDE, 0],
      [3000, 3000, 30, 20, 33, 0],
    ]),
  },
};
const scene = (x: number, y: number, more: Partial<PartingScene> = {}): PartingScene => ({
  at: at(x, y),
  tiles: [{ tile, mesh }],
  character: unit,
  tilt: undefined,
  middle: at(2048, 2048),
  covered: () => false,
  waits: false,
  woods: false,
  ...more,
});
const treeOf = (seed: number) => crownTree(0, seed, 0) / 4;
const over = (parting: Parting) => parting.crowns.map(({ tree }) => tree);

describe('the trees whose leaves are aside', () => {
  it('are all whose crown is over the mouse, and no other', () => {
    const parting = new Parting();
    expect(parting.look(scene(1010, 1000))).toBe(true);
    expect(new Set(over(parting))).toEqual(new Set([treeOf(NARROW), treeOf(WIDE)]));
    const [nearest] = parting.crowns;
    expect(nearest!.at[0]).toBeCloseTo(at(1000, 1000)[0], 6);
    expect(nearest!.radius).toBeCloseTo(30 * unit, 6);

    const beside = new Parting();
    beside.look(scene(1080, 1000));
    expect(over(beside)).toEqual([treeOf(WIDE)]);
    expect(new Parting().look(scene(2000, 2000))).toBe(false);
    expect(new Parting().look(undefined)).toBe(false);
  });

  it('are counted once, though two tiles have them', () => {
    const parting = new Parting();
    const twice = [
      { tile, mesh },
      { tile, mesh },
    ];
    parting.look(scene(3000, 3000, { tiles: twice }));
    expect(parting.crowns).toHaveLength(1);
  });

  it('are none from so far up that their crowns are a character or two', () => {
    const far = { character: (31 * unit) / PARTING.least };
    expect(new Parting().look(scene(3000, 3000, far))).toBe(false);
  });

  it('open leaf by leaf and close again, unless nothing moves', () => {
    const parting = new Parting();
    parting.step(1000, false);
    parting.look(scene(3000, 3000));
    expect(parting.moves).toBe(true);
    parting.step(1000 + PARTING.opens / 2, false);
    expect(parting.all[0]!.share).toBeCloseTo(0.5);
    parting.step(1000 + PARTING.opens, false);
    expect(parting.all[0]!.share).toBe(1);
    expect(parting.moves).toBe(false);

    // The mouse has left: the crown is whole before it covers anybody again.
    expect(parting.look(scene(2000, 2000))).toBe(false);
    expect(parting.moves).toBe(true);
    let now = 1000 + PARTING.opens;
    expect(parting.step((now += 100), false)).toBe(false);
    expect(parting.crowns).toHaveLength(1);
    parting.step((now += 100), false);
    expect(parting.step(now + 100, false)).toBe(true);
    expect(parting.all).toEqual([]);

    parting.look(scene(3000, 3000));
    parting.step(now + 101, true);
    expect(parting.all[0]!.share).toBe(1);
  });

  it('do not blink at their edge', () => {
    const parting = new Parting();
    const justPast = 3000 + 30 * (1 + PARTING.keeps) * 0.5;
    expect(parting.look(scene(justPast, 3000))).toBe(false);
    parting.look(scene(3000, 3000));
    parting.look(scene(justPast, 3000));
    parting.step(0, true);
    expect(parting.crowns).toHaveLength(1);
    parting.look(scene(3000 + 30 * PARTING.keeps + 1, 3000));
    parting.step(1, true);
    expect(parting.crowns).toHaveLength(0);
  });

  it('give way to the next ones, and are never more than the shaders take', () => {
    const crowd = packTrees(
      Array.from({ length: 9 }, (_, i) => [500 + 3 * i, 500, 60, 8, 100 + i, 0]),
    );
    const tiles = [
      { tile, mesh },
      { tile, mesh: { trees: { records: crowd } } },
    ];
    const parting = new Parting();
    parting.look(scene(500, 500, { tiles }));
    expect(parting.crowns).toHaveLength(PARTING.most);
    parting.look(scene(3000, 3000, { tiles }));
    expect(parting.crowns).toHaveLength(PARTING.most);
    expect(over(parting)).toContain(treeOf(33));
  });

  it('are where a map that leans shows their crowns', () => {
    const tilt: Tilt = { middle: [0, 0], each: 0.01 };
    const [middle, trunk] = [2048, 3000];
    const parting = new Parting();
    parting.look(scene(trunk, trunk, { tilt: undefined }));
    const { raised } = parting.crowns[0]!;
    const seen = middle + (trunk - middle) * growthAt(tilt, raised);
    expect(seen - trunk).toBeGreaterThan(5);
    const leans = new Parting();
    // The far rim of the crown, which on a flat map is beside it.
    expect(leans.look(scene(seen + 20, seen + 20))).toBe(false);
    expect(leans.look(scene(seen + 20, seen + 20, { tilt }))).toBe(true);
    // Until it is known what is seen there none opens, and one that is open stays so.
    expect(new Parting().look(scene(seen, seen, { tilt, waits: true }))).toBe(false);
    leans.look(scene(seen, seen, { tilt, waits: true }));
    leans.step(0, true);
    expect(leans.crowns).toHaveLength(1);
  });

  it('are none of those that something higher covers there, though they were open', () => {
    const covered = ({ high }: { high: number }) => high < 10;
    const parting = new Parting();
    parting.look(scene(1010, 1000));
    parting.look(scene(1010, 1000, { covered }));
    parting.step(0, true);
    expect(over(parting)).toEqual([treeOf(WIDE)]);
  });

  it('are in a wood the ones where the mouse is, and then where it goes', () => {
    const parting = new Parting();
    parting.look(scene(2000, 2000, { woods: true }));
    parting.step(0, true);
    expect(parting.all).toEqual([expect.objectContaining({ wood: true, share: 1 })]);
    expect(parting.crowns).toEqual([]);
    parting.look(scene(2000, 2000 + 0.2 / unit, { woods: true }));
    parting.step(5, false);
    expect(parting.all).toHaveLength(1);
    parting.look(scene(2000, 2000 + 9 / unit, { woods: true }));
    parting.step(10, false);
    // Those it has left close, one by one, while the next are open.
    expect(parting.all).toHaveLength(2);
    parting.look(undefined);
    parting.step(20, true);
    expect(parting.all).toEqual([]);
  });

  it('stay open for a while after a tap', () => {
    const parting = new Parting();
    parting.tap([1, 2], 500);
    expect(parting.held(500 + PARTING.stays - 1)).toEqual([1, 2]);
    expect(parting.held(500 + PARTING.stays)).toBeUndefined();
    parting.tap([1, 2], 500);
    parting.forget();
    expect(parting.held(501)).toBeUndefined();
  });
});

it('a click under an open tree is on the tree, as far as its crown goes', () => {
  const trunk = at(3000, 3000);
  const tree = { at: trunk, share: 1, radius: 5, key: 'narra' };
  // Three meters east of the trunk.
  const ground = crownGround(at(3000 + 3 / unit, 3000), tree);
  expect(ground).toMatchObject({ kind: 'crown', feature: null });
  // Clicks on it are counted by the tree, wherever on it they are.
  expect(nameOf(ground)).toBe(nameOf(crownGround(at(3000, 3000 + 4 / unit), tree)));
  expect(nameOf(ground)).not.toBe(nameOf(crownGround(at(3000, 3000), { ...tree, key: 'talisay' })));
  expect(ground.kindAt(1.8, 0)).toBe('crown');
  expect(ground.kindAt(-7.8, 0)).toBe('crown');
  expect(ground.kindAt(2.2, 0)).toBeUndefined();
  expect(ground.classAt(-8.2, 0)).toBeUndefined();
  expect(ground.sameAt(0, 0)).toBe(true);
});
