import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { uploadLife, type CellTargets, type GL } from '../gpu';
import type { ThemeResources } from '../gpu-context';
import { buildLifeGlyphs } from '../life/draw';
import type { VisibleAgent } from '../life/simulate';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { loadLate } from '../late-loader';
import { lifePass, lifeRaster, type GridPlacement, type View } from '../passes';
import { themes } from '../theme';

beforeAll(loadLate);

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  uploadLife: vi.fn(),
}));

const resources = {
  map: { atlas: { index: () => 1 }, lifeGlyphs: buildLifeGlyphs(() => 1) },
} as unknown as ThemeResources;
const placement: GridPlacement = {
  grid: { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 },
  tileMatrix: () => [],
  toCell: (x, y) => [x * 2, y],
};
const view: View = {
  camera: { lng: 0, lat: 0, zoom: 20 },
  dpr: 1,
  cellDev: { w: 6, h: 12 },
  labelDev: { w: 6, h: 12 },
  detailZoom: 20,
  width: 768,
  height: 1152,
};
const car = (row: number): VisibleAgent => ({
  kind: 'vehicle',
  vehicle: 'car',
  lng: 32,
  lat: row,
  ahead: [33, row],
  side: [32, row + 1],
  paint: 0,
  flap: 0,
});
const COLS = 128;
let targets: CellTargets;
beforeEach(() => {
  targets = { cols: COLS, rows: 96 } as CellTargets;
  vi.clearAllMocks();
});
const pass = (agents: VisibleAgent[]) =>
  lifePass({} as GL, targets, resources, themes.dark, view, placement, agents, {
    altitude: 40,
    azimuth: 120,
  });

it('uploads the shadows of whoever moves, not them: they are drawn in characters', () => {
  pass([car(48)]);
  const texels = vi.mocked(uploadLife).mock.lastCall![2];
  let shadows = 0;
  for (let at = 0; at < texels.length; at += 4) {
    expect(texels[at + 2]! & LIFE_AGENT_MASK).toBe(0);
    if (texels[at]) shadows++;
  }
  expect(shadows).toBeGreaterThan(0);
  // What is under the pointer is still known (atlas/pointer.ts).
  expect(lifeRaster(targets)!.owners.filter(Boolean).length).toBeGreaterThan(4);
});

it('uploads only the rows that hold a shadow, or did', () => {
  const rows = () => vi.mocked(uploadLife).mock.lastCall![3]!;
  pass([car(20)]);
  const [first, end] = rows();
  expect(first).toBeGreaterThan(10);
  expect(end).toBeLessThan(30);
  pass([car(70)]);
  expect(rows()[0]).toBe(first);
  expect(rows()[1]).toBeGreaterThan(60);
  pass([]);
  expect(rows()[0]).toBeGreaterThan(60);
  // Nothing there, and nothing left to clear.
  const calls = vi.mocked(uploadLife).mock.calls.length;
  pass([]);
  expect(uploadLife).toHaveBeenCalledTimes(calls);
});
