import { expect, it, vi } from 'vitest';
import { packTrees } from '../raster/tree-records';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { classId, type RenderClass } from '../classes';
import type { FeatureInfo } from '../raster/geometry';
import { raisedOf } from '../tilt';
import { crownGround, Parting } from '../touch/parting';
import { isUnder, openTreeAt, orItsTree, PartingState, seenAt, stepParting } from './parting';
import type { AtlasState } from './state';

const tile = { z: 16, x: 55_247, y: 30_252 };
const [lng, lat] = tileToLngLat(tile, { x: 2000, y: 2000 });
const radius = 30 * metersPerUnit(tile);
const mesh = { trees: { records: packTrees([[2000, 2000, 30, 10, 5, 0]]) } };

/** A map with one tree in the middle of the screen, and the mouse on it. */
const features: (FeatureInfo | undefined)[] = [
  undefined,
  { id: 'church', class: 'building_worship', height: 14 },
  { id: 'shed', class: 'building', height: 3 },
  { id: 'plaza', class: 'plaza' },
  { id: 'statue', class: 'monument' },
];
const [CHURCH, SHED, PLAZA, STATUE] = [1, 2, 3, 4];
const map = (more: object = {}) => {
  const parting = new PartingState();
  parting.trees = new Parting();
  return {
    parting,
    pointer: { mouseAt: [100, 100], cursorCrownDirty: false },
    camera: { lng, lat, zoom: 19 },
    cells: { crownTiles: [{ tile, mesh }] },
    picture: { still: { crowned: false } },
    modules: { touch: { TOUCH_ZOOM: 17, crownGround } },
    source: { feature: (index: number) => features[index] },
    interactive: ({ id }: FeatureInfo) => id !== 'shed',
    reads: {},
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

it('leaves a roof that is higher than the tree beside it to its building', () => {
  const atlas = map();
  stepParting(atlas, 0, true);
  expect(open(atlas)).toEqual([1]);
  // The pick says so a moment later; a lower one is under the tree.
  atlas.parting.under = CHURCH;
  stepParting(atlas, 16, true);
  expect(open(atlas)).toEqual([]);
  atlas.parting.under = SHED;
  stepParting(atlas, 32, true);
  expect(open(atlas)).toEqual([1]);
});

it('has a click under an open tree be the tree’s, but for a higher roof and a statue with facts', () => {
  const atlas = map();
  stepParting(atlas, 0, true);
  const tree = openTreeAt(atlas, [100, 100]);
  const click = (index: number, by: typeof tree) =>
    orItsTree(atlas, by, [lng, lat], undefined, features[index] ?? null);
  for (const index of [0, SHED, PLAZA]) {
    expect(click(index, tree)).toMatchObject({
      over: true,
      clicked: { kind: 'crown' },
      feature: null,
    });
    expect(isUnder(atlas, tree!.tree, features[index])).toBe(false);
  }
  for (const index of [CHURCH, STATUE])
    expect(click(index, tree)).toEqual({
      over: false,
      clicked: undefined,
      feature: features[index],
    });
  // Without an open tree whatever is there.
  expect(click(PLAZA, undefined).feature).toBe(features[PLAZA]);
});

it('opens none on a map that leans before it is known what is seen, nor behind something higher', () => {
  let seen: object | undefined;
  const tiltRead = { leans: true, copies: 0, at: () => seen };
  const atlas = map({ tilt: 15, modules: { touch: { TOUCH_ZOOM: 17 }, tiltRead } });
  const after = (what: object | undefined) => {
    seen = what;
    tiltRead.copies++;
    stepParting(atlas, tiltRead.copies, true);
    return open(atlas).length;
  };
  expect(after(undefined)).toBe(0);
  expect(after({ built: true, high: raisedOf(12) })).toBe(0);
  expect(openTreeAt(atlas, [100, 100])).toBeUndefined();
  expect(after({ built: false, leaves: true, high: raisedOf(7) })).toBe(1);
  // Open, it shows a lower house behind it.
  expect(after({ built: true, high: raisedOf(6) })).toBe(1);
  expect(openTreeAt(atlas, [100, 100])).toBeDefined();
  expect(after(undefined)).toBe(1);
  expect(after({ built: true, high: raisedOf(12) })).toBe(0);
});

it('counts every change of the crowns, for whoever has read them', () => {
  const atlas = map();
  stepParting(atlas, 0, true);
  stepParting(atlas, 16, true);
  expect(atlas.parting.changes).toBe(1);
  Object.assign(atlas.pointer, { mouseAt: undefined });
  stepParting(atlas, 32, true);
  expect(atlas.parting.changes).toBe(2);
});

it('draws once more when the window loses the focus while leaves are on their way', () => {
  const atlas = map();
  stepParting(atlas, 0, false);
  stepParting(atlas, 16, false);
  expect(open(atlas)[0]).toBeLessThan(1);
  Object.assign(atlas, { drawDirty: false });
  stepParting(atlas, 32, true);
  expect([open(atlas), atlas.drawDirty]).toEqual([[1], true]);
});

it('looks for a wood only where one is near', () => {
  // A row of cells some 2 m wide, with the mouse over the one in the middle.
  const woods = (at: number, cls: RenderClass = 'trees') => {
    const texels = new Uint8Array(4 * 21);
    texels[4 * at] = classId(cls);
    const classRead = { texels, left: 100, top: 7, width: 21, height: 1, toCell: () => [110.5, 7.5] }; // prettier-ignore
    const picture = { still: { crowned: false }, themeRes: { map: { cellDev: { w: 7, h: 14 } } } };
    const atlas = map({ reads: { classRead }, cells: { crownTiles: [] }, picture });
    stepParting(atlas, 0, true);
    return atlas.parting.trees!.all.length;
  };
  expect(woods(10)).toBe(1);
  expect(woods(11)).toBe(1);
  expect(woods(10, 'grass')).toBe(0);
  expect(woods(0)).toBe(0);
  expect(woods(20)).toBe(0);
});
