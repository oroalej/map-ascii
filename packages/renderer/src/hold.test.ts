import { expect, it } from 'vitest';
import { asciiBox, asciiGrid } from './ascii';
import { project, unproject, zoomAround } from './camera';
import { placeGrid, shiftGrid, type View } from './grid';
import { holdGrid, type HeldGrid } from './hold';

const home = { lat: 13.6245, lng: 123.1859 };
const viewAt = (zoom: number, over: Partial<View> = {}): View => ({
  camera: { ...home, zoom },
  dpr: 2,
  cellDev: { w: 7, h: 11 },
  labelDev: { w: 18, h: 36 },
  detailZoom: 18,
  width: 824,
  height: 1784,
  ...over,
});
const boxOf = (view: View) => asciiBox(view.camera.zoom, view.dpr);
/** The characters in a view, once their grid is held after the one before. */
const lettersIn = (view: View, before?: HeldGrid) => {
  const held = holdGrid(view, boxOf(view), before);
  const { grid } = placeGrid(view, view.cellDev, 200, 200, undefined, [3, 5]);
  const { base, offset, box } = asciiGrid(view, { ...grid, letters: held.slip });
  const middle = [view.width / 2, view.height / 2].map((at, i) => (at + offset[i]!) / box[i]! + base[i]!); // prettier-ignore
  return { held, middle };
};

it('pins a grid to the ground until the camera zooms', () => {
  const view = viewAt(17.3);
  const held = holdGrid(view, [11, 18]);
  expect(held.slip).toEqual([0, 0]);
  const east = { ...view, camera: { ...view.camera, lng: home.lng + 0.0004 } };
  expect(holdGrid(east, [11, 18], held).slip).toEqual([0, 0]);
});

it('keeps the same character in the middle of the screen through a zoom, also as it grows by a px', () => {
  let { held, middle: was } = lettersIn(viewAt(17.3));
  const boxes = new Set<number>();
  for (let zoom = 17.32; zoom < 19.5; zoom += 0.02) {
    const view = viewAt(zoom);
    boxes.add(boxOf(view)[0]);
    const now = lettersIn(view, held);
    for (const i of [0, 1]) expect(now.middle[i], `${zoom}`).toBeCloseTo(was[i]!, 0);
    ({ held, middle: was } = now);
  }
  expect(boxes.size).toBeGreaterThan(1);
});

it('keeps them there in a zoom at the mouse too, wherever that is', () => {
  let view = viewAt(17.9);
  let { held, middle: was } = lettersIn(view);
  for (let i = 0; i < 20; i++) {
    view = { ...view, camera: zoomAround(view.camera, view.camera.zoom + 0.002, [-160, 300]) };
    const now = lettersIn(view, held);
    for (const i of [0, 1]) expect(now.middle[i]).toBeCloseTo(was[i]!, 0);
    ({ held, middle: was } = now);
  }
});

it('lets the characters go along with the ground where a zoom is mostly a pan', () => {
  const [from, to] = [viewAt(17.3), viewAt(17.3001)];
  // A finger's width to the east at the same time.
  const [x, y] = project(home.lng, home.lat, 17.3001);
  const [lng, lat] = unproject(x + 50, y, 17.3001);
  const { held, middle } = lettersIn(from);
  const next = lettersIn({ ...to, camera: { lng, lat, zoom: 17.3001 } }, held);
  expect(next.middle[0]! - middle[0]!).toBeCloseTo(100 / boxOf(to)[0], 0);
  expect(next.middle[1]).toBeCloseTo(middle[1]!, 0);
});

it('has nothing to hold after a jump to somewhere else, or on another screen', () => {
  const view = viewAt(17.3);
  const { held } = lettersIn(view);
  const near = holdGrid(viewAt(17.4), [11, 18], held);
  expect(near.slip).not.toEqual([0, 0]);
  const far = { ...viewAt(17.4), camera: { lat: 13.65, lng: 123.24, zoom: 17.4 } };
  expect(holdGrid(far, [11, 18], held).slip).toEqual([0, 0]);
  expect(holdGrid(viewAt(17.4, { dpr: 1 }), [11, 18], held).slip).toEqual([0, 0]);
});

it('has every place on the map where it was on the screen, however far its grid is off', () => {
  const view = viewAt(17.3);
  const onScreen = (slip: readonly [number, number]) => {
    const { toCell, fromCell, tileMatrix, world, grid } = placeGrid(view, view.cellDev, 200, 300, undefined, slip); // prettier-ignore
    const px = (col: number, row: number) => [col * 7 - grid.shiftX, row * 11 - grid.shiftY];
    const [col, row] = toCell(home.lng, home.lat);
    const [lng, lat] = fromCell!(col, row);
    expect([lng, lat]).toEqual([expect.closeTo(home.lng, 9), expect.closeTo(home.lat, 9)]);
    const tile = { z: 14, x: Math.floor(((home.lng + 180) / 360) * 2 ** 14), y: 7564 };
    const m = tileMatrix(tile);
    const [mercatorX, mercatorY] = project(home.lng, home.lat, 0);
    return [
      px(col, row),
      px(((m[12]! + 1) / 2) * 200, ((m[13]! + 1) / 2) * 300),
      px(mercatorX * world![0] - world![2], mercatorY * world![1] - world![3]),
    ].flat();
  };
  const plain = onScreen([0, 0]);
  for (const [i, at] of onScreen([-1234, 40567]).entries()) expect(at).toBeCloseTo(plain[i]!, 3);
  // Nor does a pan lose it.
  const { grid } = placeGrid(view, view.cellDev, 200, 300, undefined, [5, 6]);
  expect(shiftGrid(view, view.cellDev, { ...grid, letters: [7, 8] })).toEqual({ ...grid, letters: [7, 8] }); // prettier-ignore
});
