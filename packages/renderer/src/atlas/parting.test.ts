import { expect, it, vi } from 'vitest';
import { packTrees } from '../raster/tree-records';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { Parting } from '../touch/parting';
import { openTreeAt, PartingState, seenAt, stepParting } from './parting';
import type { AtlasState } from './state';

const tile = { z: 16, x: 55_247, y: 30_252 };
const [lng, lat] = tileToLngLat(tile, { x: 2000, y: 2000 });
const radius = 30 * metersPerUnit(tile);
const mesh = { trees: { records: packTrees([[2000, 2000, 30, 10, 5, 0]]) } };

/** A map with one tree in the middle of the screen, and the mouse on it. */
const map = (more: object = {}) => {
  const parting = new PartingState();
  parting.trees = new Parting();
  return {
    parting,
    pointer: { mouseAt: [100, 100], cursorCrownDirty: false },
    camera: { lng, lat, zoom: 19 },
    cells: { crownTiles: [{ tile, mesh }] },
    picture: { still: { crowned: false } },
    modules: { touch: { TOUCH_ZOOM: 17 } },
    canvas: { clientWidth: 200, clientHeight: 200, width: 200, height: 200 },
    travel: {},
    answers: {},
    view: {},
    options: {},
    dpr: 1,
    tilt: 0,
    drawDirty: false,
    ...more,
  } as unknown as AtlasState;
};
const open = (atlas: AtlasState) => atlas.parting.trees!.crowns.map(({ share }) => share);

it('opens the tree the mouse is on, and has the crowns drawn without it', () => {
  const atlas = map();
  stepParting(atlas, 0, true);
  expect(open(atlas)).toEqual([1]);
  expect([atlas.pointer.cursorCrownDirty, atlas.drawDirty]).toEqual([true, true]);
  // The mouse is off the map: the crown is over them again.
  Object.assign(atlas, { drawDirty: false });
  Object.assign(atlas.pointer, { mouseAt: undefined, cursorCrownDirty: false });
  stepParting(atlas, 16, true);
  expect(open(atlas)).toEqual([]);
  expect([atlas.pointer.cursorCrownDirty, atlas.drawDirty]).toEqual([true, true]);
});

it('looks the trees up only when the mouse or the map has moved, and asks for no picture between', () => {
  const atlas = map();
  const look = vi.spyOn(atlas.parting.trees!, 'look');
  for (let now = 0; now < 400; now += 16) stepParting(atlas, now, false);
  expect(look).toHaveBeenCalledOnce();
  Object.assign(atlas, { drawDirty: false });
  Object.assign(atlas.pointer, { cursorCrownDirty: false });
  stepParting(atlas, 416, false);
  expect([atlas.pointer.cursorCrownDirty, atlas.drawDirty]).toEqual([false, false]);
  Object.assign(atlas.pointer, { mouseAt: [101, 100] });
  stepParting(atlas, 432, false);
  expect(look).toHaveBeenCalledTimes(2);
  expect(atlas.pointer.cursorCrownDirty).toBe(false);
});

it('opens none from farther up, before the trees draw themselves, on a flight or under the little cloud', () => {
  for (const more of [
    { camera: { lng, lat, zoom: 16.9 } },
    { picture: { still: { crowned: true } } },
    { picture: {} },
    { travel: { flight: {} } },
    { answers: { clouds: { shown: {} } } },
  ]) {
    const atlas = map(more);
    stepParting(atlas, 0, true);
    expect(open(atlas)).toEqual([]);
  }
  const early = map();
  early.parting.trees = undefined;
  expect(() => stepParting(early, 0, true)).not.toThrow();
  expect(openTreeAt(early, [100, 100])).toBeUndefined();
});

it('keeps what a tap has opened, until a mouse is back', () => {
  const atlas = map({ pointer: { mouseAt: undefined } });
  const trees = atlas.parting.trees!;
  trees.tap([lng, lat], 0);
  stepParting(atlas, 10, true);
  expect(open(atlas)).toEqual([1]);
  Object.assign(atlas.pointer, { mouseAt: [5, 5] });
  stepParting(atlas, 20, true);
  expect(open(atlas)).toEqual([]);
  Object.assign(atlas.pointer, { mouseAt: undefined });
  stepParting(atlas, 30, true);
  expect(open(atlas)).toEqual([]);
});

it('counts an open tree as its crown for whoever asks what is there', () => {
  const atlas = map();
  expect(openTreeAt(atlas, [100, 100])).toBeUndefined();
  stepParting(atlas, 0, true);
  expect(openTreeAt(atlas, [101, 100])!.tree.radius).toBeCloseTo(radius);
  expect(openTreeAt(atlas, [2, 100])).toBeUndefined();
  // A flat map has nothing to add to that.
  expect(seenAt(atlas, [101, 100])).toBeUndefined();
  const under = { built: true, leaves: false, thing: true, foot: [0, 0], high: 0 };
  Object.assign(atlas.modules, { tiltRead: { at: () => under } });
  expect(seenAt(atlas, [101, 100])).toMatchObject({ built: false, leaves: true, thing: false });
  expect(seenAt(atlas, [2, 100])).toBe(under);
});

it('opens none behind a house of a map that leans', () => {
  const seen = { built: true, leaves: false };
  const atlas = map({ modules: { touch: { TOUCH_ZOOM: 17 }, tiltRead: { at: () => seen } } });
  stepParting(atlas, 0, true);
  expect(open(atlas)).toEqual([]);
  seen.leaves = true;
  Object.assign(atlas.pointer, { mouseAt: [100, 101] });
  stepParting(atlas, 1, true);
  expect(open(atlas)).toEqual([1]);
});
