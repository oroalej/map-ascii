import { expect, it, vi } from 'vitest';
import { offsetUtility, type UtilityPole, type UtilitySpan } from '@atlas/shared';
import type { CellTargets, GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import { placeGrid, type View } from './grid';
import type { StreetFixture } from './life/fixtures';
import { spanCables } from './life/utilities';
import { cablePass, cableRecords, LINES, type LineFrame } from './lines';
import { ROAD_STRIDE, RoadShape } from './raster/road-records';
import { metersPerUnit, tileToLngLat } from './raster/tile-space';
import { roadPlace, type RoadTarget } from './roads';
import { LINE_STEPS } from './shaders/lines';

const origin: [number, number] = [123.19, 13.62];
const pole = (id: string, east: number): UtilityPole => ({
  id,
  road: 'r',
  component: 'r/0',
  at: offsetUtility(origin, east, 0),
  heading: [1, 0],
  normal: [0, 1],
  transformer: false,
});
const span = (id: string, seed = 7): UtilitySpan => ({
  id,
  kind: 'corridor',
  from: pole('a', -20),
  to: pole('b', 20),
  seed,
});
const rows = (records: Float32Array) =>
  Array.from({ length: records.length / ROAD_STRIDE }, (_, i) =>
    Array.from(records.slice(i * ROAD_STRIDE, (i + 1) * ROAD_STRIDE)),
  );

it('ties a span’s cables to its poles: one for far out, its several for close to', () => {
  const s = span('a|b');
  const { records, tile } = cableRecords([s]);
  const unit = metersPerUnit(tile);
  const [far, ...near] = rows(records);
  expect(far!.slice(4)).toEqual([0, 0, RoadShape.cable, Math.fround(spanCables(s).draw), 0, 0]);
  const [lng, lat] = tileToLngLat(tile, { x: far![0]!, y: far![1]! });
  expect(lng).toBeCloseTo(s.from.at[0], 6);
  expect(lat).toBeCloseTo(s.from.at[1], 6);
  const cables = near.filter((r) => r[6] === RoadShape.cable);
  expect(cables).toHaveLength(spanCables(s).traces.length);
  cables.forEach((r, i) => {
    const { offset, push } = spanCables(s).traces[i]!;
    // Across the poles is north here, which is up the tile.
    expect((far![1]! - r[1]!) * unit).toBeCloseTo(offset, 1);
    expect(r[4]).toBeCloseTo(-push, 5);
    expect(r[8]).toBe(1);
  });
});

it('coils cable by the poles that carry one', () => {
  const coiled = Array.from({ length: 40 }, (_, i) => span(`s${i}`)).filter((s) =>
    spanCables(s).tangles.some(Boolean),
  );
  expect(coiled.length).toBeGreaterThan(0);
  const wanted = coiled.flatMap((s) => spanCables(s).tangles).filter(Boolean).length;
  const coils = rows(cableRecords(coiled).records).filter((r) => r[6] === RoadShape.tangle);
  expect(coils).toHaveLength(wanted);
  for (const [ax, ay, bx, by, radius] of coils) {
    expect([bx, by]).toEqual([ax, ay]);
    expect(radius).toBeCloseTo(LINES.coil);
  }
});

const view = (zoom: number): View => ({
  camera: { lat: origin[1], lng: origin[0], zoom },
  dpr: 1,
  cellDev: { w: 3, h: 5 },
  labelDev: { w: 9, h: 18 },
  detailZoom: 20,
  width: 640,
  height: 400,
});

it('puts a cable where the cells put its poles', () => {
  const v = view(20),
    targets = { cols: 260, rows: 100 };
  const placement = placeGrid(v, v.cellDev, targets.cols, targets.rows);
  const s = span('a|b');
  const { records, tile } = cableRecords([s]);
  const place = roadPlace(placement.tileMatrix(tile), targets, v, placement.grid);
  const [col, row] = placement.toCell(...s.to.at);
  expect(records[2]! * place[0] + place[2]).toBeCloseTo(col * 3 - placement.grid.shiftX, 1);
  expect(records[3]! * place[1] + place[3]).toBeCloseTo(row * 5 - placement.grid.shiftY, 1);
});

it('uploads the network once, and draws nothing where the band hides it', () => {
  const calls = { draw: vi.fn(), data: vi.fn() };
  const spies: Record<string, unknown> = {
    drawArraysInstanced: calls.draw,
    bufferData: calls.data,
  };
  const gl = new Proxy(spies, {
    get: (target, key: string) => (target[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const targets = { cols: 260, rows: 100, sub: {} } as unknown as CellTargets;
  const theme = {
    uniforms: { fixtures: Array(33).fill(0.5) },
    map: { tables: { colors: new Float32Array(300) } },
  } as unknown as ThemeResources;
  const programs = {} as Programs;
  const program = { program: {}, uniformSetters: {} };
  const draw = (fixtures: StreetFixture[], zoom = 20) => {
    const v = view(zoom);
    const placement = placeGrid(v, v.cellDev, targets.cols, targets.rows);
    const frame = {
      view: v,
      grid: placement.grid,
      labelGrid: placement.grid,
      moon: 0,
      weather: { rain: 0 },
      lighting: { u_lampShow: 0, u_daylight: 1 },
      strength: 1,
    } as unknown as LineFrame;
    const road = {} as RoadTarget;
    cablePass(gl, programs, program, road, targets, theme, frame, placement, fixtures);
  };
  const fixtures: StreetFixture[] = [{ kind: 'utility-span', span: span('a|b') }];
  draw(fixtures, 17);
  expect(calls.data).not.toHaveBeenCalled();
  draw(fixtures);
  draw(fixtures);
  expect(calls.data).toHaveBeenCalledTimes(1);
  expect(calls.draw).toHaveBeenCalledTimes(2);
  expect(calls.draw.mock.calls[0]).toEqual([
    'TRIANGLE_STRIP',
    0,
    2 * LINE_STEPS + 2,
    programs.cables!.count,
  ]);
  draw([]);
  expect(calls.data).toHaveBeenCalledTimes(2);
  expect(calls.draw).toHaveBeenCalledTimes(2);
});
