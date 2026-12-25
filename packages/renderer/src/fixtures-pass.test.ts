import { expect, it, vi } from 'vitest';
import { fixturePass } from './fixture-pass';
import { placeGrid, type View } from './passes';
import type { CellTargets, GL } from './gpu';
import type { ThemeResources } from './gpu-context';
import type { StreetFixture } from './life/fixtures';
import { pedestrianState, signalState } from './life/signals';
import { SeasonalPart } from './life/seasonal-glyphs';

it('updates flashing pedestrian lenses without reprojection and reports their independent viewport visibility', () => {
  const upload = vi.fn(),
    project = vi.fn((x: number, y: number): [number, number] => [x, y]);
  const gl = { bindTexture: vi.fn(), pixelStorei: vi.fn(), texSubImage2D: upload } as unknown as GL;
  const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 19 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const placement = { ...placeGrid(view, view.cellDev, 100, 100), toCell: project };
  const fixtures: StreetFixture[] = [
    {
      kind: 'pedestrian-signal',
      crossing: 'c',
      side: 0,
      base: [40, 40],
      tip: [41, 40],
      forward: [41, 40],
      right: [40, 41],
      seed: 7,
      group: 'a',
      midBlock: false,
    },
  ];
  const flash = Array.from({ length: 1000 }, (_, i) => i / 10).find(
    (t) => pedestrianState(7, t, false, 'a') === 'flash',
  )!;
  const first = fixturePass(gl, targets, resources, view, placement, fixtures, flash, false);
  expect(first.pedestrianSignals).toBe(true);
  expect(first.trafficSignals).toBe(false);
  // Its phases are the drawing's own (drawings/streets.ts).
  fixturePass(gl, targets, resources, view, placement, fixtures, flash + 0.5, false);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(
    fixturePass(
      gl,
      targets,
      resources,
      { ...view, camera: { ...view.camera, zoom: 18 } },
      placement,
      fixtures,
      flash,
      false,
    ).pedestrianSignals,
  ).toBeUndefined();
});

it('keeps moving carnival coordinates cached', () => {
  const upload = vi.fn();
  const gl = { bindTexture: vi.fn(), pixelStorei: vi.fn(), texSubImage2D: upload } as unknown as GL;
  const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 19.5 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const project = vi.fn((lng: number, lat: number): [number, number] => [
    50 + lng * 111319.49 * 2,
    50 - lat * 111319.49,
  ]);
  const placement = { ...placeGrid(view, view.cellDev, 100, 100), toCell: project };
  const fixtures: StreetFixture[] = [
    {
      kind: 'season-installation',
      record: {
        version: 1,
        kind: 'carnival',
        id: 'cars',
        season: 'winter',
        installation: 'fair',
        anchor: 'osm:way/1',
        at: [0, 0],
        size_m: [16, 21],
        angle_deg: -20,
        seed: 1,
        style: 'bumper-cars',
      },
    },
  ];
  fixturePass(gl, targets, resources, view, placement, fixtures, 0, false);
  const bytes = (upload.mock.calls[0]!.at(-1) as Uint8Array).slice();
  expect(
    bytes.some((_, at) => at % 4 === 1 && (bytes[at]! & 63) === SeasonalPart.bumperMotion),
  ).toBe(true);
  project.mockClear();
  fixturePass(gl, targets, resources, view, placement, fixtures, 5, false);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(project).not.toHaveBeenCalled();
});

it('caches viewport utility visibility and updates it when only the visible bounds change', () => {
  const upload = vi.fn();
  const gl = {
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texSubImage2D: upload,
  } as unknown as GL;
  const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 18.5 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const project = vi.fn((x: number, y: number): [number, number] => [x, y]);
  const original = placeGrid(view, view.cellDev, 100, 100);
  // A forward-only placement: its identity projection has no geographic inverse.
  const placement = {
    ...original,
    fromCell: undefined,
    grid: { ...original.grid, shiftX: 0, shiftY: 0 },
    toCell: project,
  };
  const fixtures: StreetFixture[] = [
    {
      kind: 'utility-pole',
      pole: {
        id: 'p',
        road: 'r',
        component: 'r/0',
        at: [70.5, 30.5],
        heading: [1, 0],
        normal: [0, 1],
        transformer: false,
      },
    },
  ];
  const pass = (v: View, clock: number) =>
    fixturePass(gl, targets, resources, v, placement, fixtures, clock, false).utilities;
  expect(pass(view, 0)).toBe(true);
  project.mockClear();
  expect(pass(view, 1)).toBe(true);
  expect(pass({ ...view, width: 100 }, 1)).toBe(false);
  expect(pass(view, 2)).toBe(true);
  expect(project).not.toHaveBeenCalled();
  const zoomed = { ...view, camera: { ...view.camera, zoom: 19.5 } };
  pass(zoomed, 2);
  expect(project).toHaveBeenCalled();
  targets.cols = 120;
  pass(zoomed, 2);
  expect(upload.mock.calls.at(-2)!.at(-1)).toHaveLength(120 * 100 * 4);
});

it('reports margin streetlights and signals once an offset-only pan brings them on screen', () => {
  const gl = {
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texSubImage2D: vi.fn(),
  } as unknown as GL;
  const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 19.5 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const project = vi.fn((x: number, y: number): [number, number] => [x, y]);
  const original = placeGrid(view, view.cellDev, 100, 100);
  const at = (shiftY: number) => ({
    ...original,
    fromCell: undefined,
    grid: { ...original.grid, shiftX: 0, shiftY },
    toCell: project,
  });
  const body = (row: number) => ({
    base: [40.5, row] as [number, number],
    tip: [42.5, row] as [number, number],
    forward: [43.5, row] as [number, number],
    right: [40.5, row + 1] as [number, number],
    seed: 3,
  });
  // Rows 80+ lie below the 500 px screen (rows 0-55) at shiftY 0: margin only.
  const fixtures: StreetFixture[] = [
    { kind: 'streetlight', ...body(80.5), state: 0, roadCenter: [44.5, 80.5] },
    { kind: 'signal', ...body(90.5), group: 'a', midBlock: false },
  ];
  const first = fixturePass(gl, targets, resources, view, at(0), fixtures, 0, false);
  expect(first).toMatchObject({ streetlights: false, trafficSignals: false });
  project.mockClear();
  // Scrolled down 40 rows without repacking: both are now on screen.
  const shifted = fixturePass(gl, targets, resources, view, at(360), fixtures, 0, false);
  expect(project).not.toHaveBeenCalled();
  expect(shifted).toMatchObject({ streetlights: true, trafficSignals: true });
  // Back again: off screen once more.
  expect(fixturePass(gl, targets, resources, view, at(0), fixtures, 0, false)).toMatchObject({
    streetlights: false,
    trafficSignals: false,
  });
  expect(project).not.toHaveBeenCalled();
});

it('caches projection and rebuilds only for phase, geometry, grid, or atlas changes', () => {
  const upload = vi.fn();
  // Only the texture-upload surface is needed by this CPU pass test.
  const gl = { bindTexture: vi.fn(), pixelStorei: vi.fn(), texSubImage2D: upload } as unknown as GL;
  const targets = { cols: 100, rows: 100, fixtureTex: {}, signalLightTex: {} } as CellTargets;
  const resources = { map: { atlas: { index: () => 300 } } } as unknown as ThemeResources;
  const view: View = {
    camera: { lng: 0, lat: 0, zoom: 19 },
    dpr: 1,
    width: 500,
    height: 500,
    cellDev: { w: 5, h: 9 },
    labelDev: { w: 10, h: 18 },
    detailZoom: 20,
  };
  const project = vi.fn((x: number, y: number): [number, number] => [x, y]);
  const placement = { ...placeGrid(view, view.cellDev, 100, 100), toCell: project };
  const fixtures: StreetFixture[] = [
    {
      kind: 'utility-pole',
      pole: {
        id: 'p',
        road: 'r',
        component: 'r/0',
        at: [30, 30],
        heading: [1, 0],
        normal: [0, 1],
        transformer: false,
      },
    },
    {
      kind: 'signal',
      base: [40.5, 40.5],
      tip: [41.5, 40.5],
      forward: [41.5, 40.5],
      right: [40.5, 41.5],
      seed: 7,
      group: 'a',
      midBlock: false,
    },
  ];
  fixturePass(gl, targets, resources, view, placement, fixtures, 0, false);
  expect(upload).toHaveBeenCalledTimes(2);
  project.mockClear();
  fixturePass(gl, targets, resources, view, placement, fixtures, 0, false);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(project).not.toHaveBeenCalled();
  const changed = Array.from({ length: 100 }, (_, i) => i).find(
    (t) => signalState(7, t).a !== signalState(7, 0).a,
  )!;
  fixturePass(gl, targets, resources, view, placement, fixtures, changed, false);
  // Only its phase: what it lights stays where it is.
  expect(upload).toHaveBeenCalledTimes(3);
  expect(project).not.toHaveBeenCalled();
  fixturePass(gl, targets, resources, view, placement, fixtures, changed, true);
  expect(project).toHaveBeenCalled();
  expect(upload).toHaveBeenCalledTimes(5);
  fixturePass(gl, { ...targets }, resources, view, placement, fixtures, changed, false);
  expect(upload).toHaveBeenCalledTimes(7);
  fixturePass(
    gl,
    targets,
    { map: { atlas: { index: () => 301 } } } as unknown as ThemeResources,
    view,
    placement,
    fixtures,
    changed,
    false,
  );
  expect(upload).toHaveBeenCalledTimes(9);
  fixturePass(
    gl,
    targets,
    resources,
    { ...view, camera: { ...view.camera, zoom: 21 } },
    placement,
    fixtures,
    changed,
    false,
  );
  expect(upload).toHaveBeenCalledTimes(11);
  fixturePass(gl, targets, resources, { ...view, dpr: 2 }, placement, fixtures, changed, false);
  expect(upload).toHaveBeenCalledTimes(13);
  fixturePass(gl, targets, resources, view, placement, [], changed, false);
  expect(upload).toHaveBeenCalledTimes(15);
  const empty = upload.mock.calls.at(-1)!.at(-1) as Uint8Array;
  expect(empty.every((b) => b === 0)).toBe(true);
});
