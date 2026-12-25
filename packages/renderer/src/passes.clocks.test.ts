import { beforeAll, expect, it, vi } from 'vitest';
import type * as Gpu from './gpu';
import { uploadEffectClocks } from './gpu';
import { loadLate } from './late-loader';
import { effectClockPass, lifePass, lifeRaster, lightPass, placeGrid, type View } from './passes';
import type { ThemeResources } from './gpu-context';
import type { VisibleAgent } from './life/simulate';
import { themes } from './theme';

beforeAll(loadLate);

vi.mock('./gpu', async (load) => ({
  ...(await load<typeof Gpu>()),
  uploadLife: vi.fn(),
  uploadLights: vi.fn(),
  uploadEffectClocks: vi.fn((_gl, targets: Gpu.CellTargets, values?: Float32Array) => {
    targets.effectClockTex = values ? {} : undefined;
  }),
}));

it("keeps an inspected candle's own time until its light is gone, uploading only what changed", () => {
  const gl = {} as Gpu.GL;
  const targets = { cols: 8, rows: 8 } as Gpu.CellTargets;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 19 },
    dpr: 1,
    cellDev: { w: 10, h: 18 },
    labelDev: { w: 10, h: 18 },
    width: 80,
    height: 144,
    detailZoom: 18,
  };
  const placement = {
    ...placeGrid(view, view.cellDev, 8, 8),
    toCell: (lng: number, lat: number): [number, number] => [lng, lat],
  };
  const resources = { map: { atlas: { index: () => 1 } } } as unknown as ThemeResources;
  const candle: VisibleAgent = {
    kind: 'person',
    lng: 3.5,
    lat: 3.5,
    flap: 0,
    candle: true,
    candleSeed: 1,
    effectClock: -2,
  };
  const pack = (agents: VisibleAgent[]) =>
    lifePass(gl, targets, resources, themes.dark, view, placement, agents);
  pack([{ ...candle, effectClock: undefined }]);
  expect(lifeRaster(targets)!.clocks).toBeUndefined();
  pack([candle]);
  const clocks = lifeRaster(targets)!.clocks!;
  expect(clocks.active).toBe(false);
  lightPass(gl, targets, view, placement, [], [candle], true);
  expect(clocks.active).toBe(true);
  expect([...clocks.values]).toContain(-2);
  expect(uploadEffectClocks).toHaveBeenCalledTimes(1);
  // Repacking an identical light map causes no clock upload.
  pack([candle]);
  lightPass(gl, targets, view, placement, [], [candle], true);
  expect(uploadEffectClocks).toHaveBeenCalledTimes(1);
  // In daylight the pools stay as they were.
  pack([{ ...candle, lng: 4.5 }]);
  effectClockPass(gl, targets);
  expect(uploadEffectClocks).toHaveBeenCalledTimes(1);
  pack([]);
  lightPass(gl, targets, view, placement, [], [], true);
  expect(targets.effectClockTex).toBeUndefined();
  expect(lifeRaster(targets)!.clocks).toBeUndefined();
  expect(uploadEffectClocks).toHaveBeenLastCalledWith(gl, targets, undefined);
});
