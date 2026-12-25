import { beforeEach, expect, it } from 'vitest';
import { TREE_KINDS } from '../classes';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { TREE_STRIDE } from '../raster/tree-records';
import type { TreeTile } from '../species';
import { marksAt } from '../touch/testing';
import type { LiveTouch } from '../touch/touches';
import { Bamboo, clumpsOf, CREAKS, LEAVES } from './bamboo';
import { metersTo, placeAt } from './frog-testing';
import { sceneOf, STRAIGHT } from './hyacinth-testing';
import type { WildCue, WildScene } from './scene';

const BAMBOO = 1 + TREE_KINDS.indexOf('bamboo');
const { tile } = STRAIGHT.tiles[0]!;
/** Trees along the north bank of a river that is 30 m wide and flows to the east. */
const grove = (kind: number, ...east: number[]): TreeTile => ({
  tile,
  mesh: {
    trees: {
      records: Float32Array.from(
        east.flatMap((x) => {
          const at = lngLatToTile(tile, ...placeAt(x, -16));
          const tree = [at.x, at.y, 5 / metersPerUnit(tile), 14, 100 + x, kind];
          expect(tree).toHaveLength(TREE_STRIDE);
          return tree;
        }),
      ),
    },
  },
});
/** A wind from the north, so that what falls comes down on the water, and how hard it presses there. */
const sceneIn = (press: number, more: Partial<WildScene> = {}): WildScene => ({
  ...sceneOf(STRAIGHT),
  trees: [grove(BAMBOO, -20, 0, 20)],
  wind: { dir: [0, 1], strength: press } as WildScene['wind'] & object,
  gust: () => press,
  ...more,
});

let them: Bamboo;
beforeEach(() => void (them = new Bamboo()));
/** What is there after so many seconds, ten frames in each, and all that was heard meanwhile. */
const play = (scene: WildScene, seconds: number, from = 0) => {
  let touches: readonly LiveTouch[] = [];
  const cues: WildCue[] = [];
  for (let i = 1; i <= seconds * 10; i++) {
    const wild = them.update({ ...scene, clock: from + i / 10 });
    touches = wild.touches ?? [];
    cues.push(...(wild.cues ?? []));
  }
  return { touches, cues };
};
const wetOf = (touches: readonly LiveTouch[]) => touches.filter(({ layer }) => layer === 'water');

it('knows the bamboo of a tile from its other trees', () => {
  const clumps = clumpsOf(grove(BAMBOO, -20, 0, 20));
  expect(clumps.map(({ at }) => Math.round(metersTo(at)[0]))).toEqual([-20, 0, 20]);
  for (const { radius } of clumps) expect(radius).toBeCloseTo(5, 3);
  expect(clumpsOf(grove(1, 0))).toEqual([]);
  expect(clumpsOf({ tile, mesh: {} })).toEqual([]);
  expect(play(sceneIn(1, { trees: [grove(1, -20, 0, 20)] }), 5)).toEqual({ touches: [], cues: [] });
});

it('lets few leaves go in still air, and many as a gust bends it', () => {
  const calm = play(sceneIn(0), 20).touches.length;
  them = new Bamboo();
  const blown = play(sceneIn(0.8), 20).touches.length;
  expect(calm).toBeLessThan(12);
  expect(blown).toBeGreaterThan(3 * calm);
  expect(blown).toBeLessThanOrEqual(LEAVES.most);
  // From afar a leaf is far less than a character.
  expect(play(sceneIn(0.8, { wide: 2.4 }), 1, 20).touches).toEqual([]);
});

it('floats those that land on the water away with the river, until they are gone', () => {
  const falling = play(sceneIn(1), 2).touches;
  expect(falling.length).toBeGreaterThan(3);
  expect(falling.every(({ layer }) => layer === 'over')).toBe(true);
  // The wind drops, and no more come down.
  const still = sceneIn(0);
  const landed = wetOf(play(still, 6, 2).touches);
  expect(landed.length).toBeGreaterThan(2);
  const later = wetOf(play(still, 10, 8).touches);
  for (const one of landed) {
    const same = later.find(({ id }) => id === one.id);
    if (!same) continue;
    const [[x, y], [east, south]] = [metersTo(one.at), metersTo(same.at)];
    expect(east - x).toBeGreaterThan(1);
    // It stays on the river.
    expect(Math.abs(south)).toBeLessThan(15.2);
    expect(Math.abs(y)).toBeLessThan(15.2);
  }
  expect(later.some(({ id }) => landed.some((one) => one.id === id))).toBe(true);
  const last = play(still, 40, 18).touches;
  expect(last.some(({ id }) => landed.some((one) => one.id === id))).toBe(false);
});

it('lays a leaf where its last swing has taken it', () => {
  const { touches } = play(sceneIn(1), 1);
  const was = new Map(touches.map(({ id, at }) => [id, metersTo(at)]));
  for (let clock = 1.02; clock < 6; clock += 0.02)
    for (const { id, at } of them.update({ ...sceneIn(0), clock }).touches ?? []) {
      const [now, before] = [metersTo(at), was.get(id)];
      if (before) expect(Math.hypot(now[0] - before[0], now[1] - before[1])).toBeLessThan(0.4);
      was.set(id, now);
    }
});

it('turns a leaf over as it falls, and opens a ring where it lands', () => {
  const [leaf] = play(sceneIn(1), 1).touches;
  const looks = new Set<string>();
  let ringed = false;
  for (let clock = 1.1; clock < 7; clock += 0.1) {
    const { touches } = them.update({ ...sceneIn(0), clock });
    const now = touches?.find(({ id }) => id === leaf!.id);
    if (!now) break;
    const marks = marksAt([now], 0);
    if (now.layer === 'over') marks.forEach(({ glyph }) => looks.add(glyph));
    else if (now.layer === 'water') ringed ||= marks.length > 2;
  }
  expect(looks.size).toBeGreaterThanOrEqual(3);
  expect(ringed).toBe(true);
});

it('creaks as a gust bends it, a clump at a time, and again only once it has come up', () => {
  expect(play(sceneIn(CREAKS.from - 0.1), 10).cues).toEqual([]);
  const { cues } = play(sceneIn(1), 20, 10);
  expect(cues.map(({ kind }) => kind)).toEqual(['creak', 'creak', 'creak']);
  expect(new Set(cues.map(({ id }) => id)).size).toBe(3);
  play(sceneIn(0), 2, 30);
  expect(play(sceneIn(1), 1, 32).cues).toHaveLength(1);
});

it('feels the gust that the visitor makes', () => {
  const front = { lngLat: placeAt(0, -16), radiusM: 8 } as unknown as WildScene['front'];
  const { cues } = play(sceneIn(0, { front }), 1);
  expect(cues.map(({ kind }) => kind)).toEqual(['creak']);
  expect(metersTo([cues[0]!.lng, cues[0]!.lat])[0]).toBeCloseTo(0, 0);
});
