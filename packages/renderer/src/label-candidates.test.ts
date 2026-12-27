import { expect, it } from 'vitest';
import { labelCandidate, labelScreenArea } from './label-candidates';
import { LabelRank } from './labels';
import { screenArea, type GridPlacement, type View } from './grid';
import type { TileLabel } from './raster/geometry';

const view: View = {
  camera: { lng: 0, lat: 0, zoom: 18 },
  dpr: 2,
  width: 800,
  height: 600,
  labelDev: { w: 20, h: 36 },
  cellDev: { w: 10, h: 18 },
  detailZoom: 19,
};
const placement: GridPlacement = {
  grid: { originCol: 0, originRow: 0, shiftX: 20, shiftY: 36 },
  toCell: (lng, lat) => [lng, lat],
  tileMatrix: () => [],
};
const label: TileLabel = {
  id: 1,
  text: 'ABC',
  rank: LabelRank.street,
  lng: 4.8,
  lat: 4.2,
  angle: 0,
  run: [
    [4, 4],
    [4, 14],
  ],
  band: { min: 18 },
};

it.each([
  [19.5, 1, 40],
  [20, 1, 41],
  [20.5, 2, 41],
  [-0.5, -0, 39],
])(
  'shares whole-cell admission while retaining fractional visibility at shift %s',
  (shiftX, left, right) => {
    const grid = { ...placement.grid, shiftX };
    expect(screenArea(view, grid, view.labelDev)).toMatchObject({ left, right });
    expect(labelScreenArea(view, grid)).toMatchObject({
      left: shiftX / 20,
      right: (shiftX + 800) / 20,
    });
    expect(screenArea(view, grid)).toEqual(screenArea(view, grid, view.cellDev));
  },
);

it('prepares fractional anchors and run lengths in horizontal cell widths', () => {
  expect(screenArea(view, placement.grid, view.labelDev)).toEqual({
    left: 1,
    top: 1,
    right: 41,
    bottom: 17,
  });
  const found = labelCandidate(label, view, placement)!;
  expect(found).toMatchObject({ mode: 'rotated', vis: 1 });
  expect(found.runCells).toBeCloseTo(18);
});
it('keeps a name within the straight stretch of its street, and off the cells', () => {
  const run = [
    [0, 0],
    [0, 10],
  ] as const;
  const at = (lat: number, text = 'ABC') =>
    labelCandidate({ ...label, text, lng: 0.3, lat, run }, view, placement)!;
  const middle = (lat: number, text?: string) => {
    const { col, row } = at(lat, text);
    expect(col).toBeCloseTo(-0.5);
    return row + 0.5;
  };
  const tall = view.labelDev.h / view.labelDev.w;
  const half = 2.5 / tall;
  expect(middle(4.3)).toBeCloseTo(4.3);
  expect(middle(0.2)).toBeCloseTo(half);
  expect(middle(9.9)).toBeCloseTo(10 - half);
  // One that is too long for it hangs over both ends alike.
  expect(middle(2, 'A name longer than the street')).toBeCloseTo(5);
});
it('excludes labels outside their band, in the blackout, and beyond the retained reach', () => {
  expect(
    labelCandidate(label, { ...view, camera: { ...view.camera, zoom: 16 } }, placement),
  ).toBeUndefined();
  expect(labelCandidate({ ...label, band: { min: 20 } }, view, placement)).toBeUndefined();
  expect(labelCandidate({ ...label, lng: -20 }, view, placement)).toBeUndefined();
  expect(labelCandidate({ ...label, lng: -7 }, view, placement)).toBeDefined();
});
it('measures a slanted run on the screen, where cells are taller than wide', () => {
  const run = [
    [0, 0],
    [0.01, 3.8888849206328957],
  ] as const;
  const dx = run[1][0] - run[0][0],
    dy = run[1][1] - run[0][1];
  expect(labelCandidate({ ...label, text: 'ABCDE', run }, view, placement)?.runCells).toBeCloseTo(
    Math.hypot(dx * view.labelDev.w, dy * view.labelDev.h) / view.labelDev.w,
  );
});
