/**
 * The road layer's lines (shaders/lines.ts): the tiles' railway tracks, and the utility network's
 * cables, which the cells could only draw in steps. Part of the road layer's module (roads.ts), so
 * outside the startup download.
 */
import {
  bandVisibility,
  offsetUtility,
  UTILITY_DETAIL_ZOOM,
  type UtilityPoint,
  type UtilitySpan,
} from '@atlas/shared';
import { classId } from './classes';
import { roadRecords, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { GridPlacement } from './grid';
import type { StreetFixture } from './life/fixtures';
import { spanCables, TANGLE_REACH, utilityOpacity } from './life/utilities';
import { optionalProgram } from './optional-programs';
import type { ProgramInfo } from './program-info';
import { ROAD_STRIDE, roadCode, RoadShape } from './raster/road-records';
import { EXTENT, lngLatToTile, metersPerUnit } from './raster/tile-space';
import { COVERS, roadPlace, type RoadFrame, type RoadLayers, type RoadTarget } from './roads';
import { LINE_STEPS, lineFragment, lineVertex } from './shaders/lines';
import { ROAD_LOOK } from './shaders/roads';
import type { TileId } from './tiles';

export const LINES = {
  /** How much of a line thick mist hides. */
  mist: 0.6,
  /** A coil's radius, m. */
  coil: 0.35,
  /** The zoom of the tile the cables are measured from. */
  zoom: 16,
} as const;

/** The program, once it has linked. Until then the cells draw the tracks and the cables. */
export const linesProgram = (gl: GL, programs: Programs): ProgramInfo | undefined =>
  optionalProgram(gl, programs, 'road-lines', lineVertex, lineFragment);

/** The cables on the GPU, as road records in a tile's units, and the fixtures they came from. */
export type CableBuffer = {
  from: readonly StreetFixture[];
  vao: WebGLVertexArrayObject | null;
  buffer: WebGLBuffer | null;
  tile: TileId;
  unitMeters: number;
  count: number;
};

/** Every span's cables as records, in units of the tile the first one starts in. */
export function cableRecords(spans: readonly UtilitySpan[]): {
  records: Float32Array;
  tile: TileId;
} {
  const start = spans[0]?.from.at ?? [0, 0];
  const world = lngLatToTile({ z: LINES.zoom, x: 0, y: 0 }, ...start);
  const tile = {
    z: LINES.zoom,
    x: Math.floor(world.x / EXTENT),
    y: Math.floor(world.y / EXTENT),
  };
  const out: number[] = [];
  const at = (p: UtilityPoint) => {
    const { x, y } = lngLatToTile(tile, ...p);
    return [x, y] as const;
  };
  for (const span of spans) {
    const { from, to } = span;
    const { draw, traces, tangles } = spanCables(span);
    const a = at(from.at),
      b = at(to.at);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!length) continue;
    const cable = roadCode(RoadShape.cable);
    out.push(...a, ...b, 0, 0, cable, draw, 0, 0);
    for (const { offset, push } of traces) {
      const tied = [from, to].flatMap((pole) =>
        at(offsetUtility(pole.at, pole.normal[0] * offset, pole.normal[1] * offset)),
      );
      // North is up the screen, so a push to the left of the span is to its right here.
      out.push(...tied, -push, 0, cable, draw, 1, 0);
    }
    const reach = TANGLE_REACH / metersPerUnit(tile) / length;
    for (const [end, other, coiled] of [
      [a, b, tangles[0]],
      [b, a, tangles[1]],
    ] as const) {
      if (!coiled) continue;
      const x = end[0] + (other[0] - end[0]) * reach,
        y = end[1] + (other[1] - end[1]) * reach;
      out.push(x, y, x, y, LINES.coil, 0, roadCode(RoadShape.tangle), draw, 1, 0);
    }
  }
  return { records: Float32Array.from(out), tile };
}

/** The buffer for these fixtures, made again when they change. */
function cableBuffer(gl: GL, programs: Programs, from: readonly StreetFixture[]): CableBuffer {
  const old = programs.cables;
  if (old?.from === from) return old;
  if (old) {
    gl.deleteVertexArray(old.vao);
    gl.deleteBuffer(old.buffer);
  }
  const { records, tile } = cableRecords(
    from.flatMap((f) => (f.kind === 'utility-span' ? [f.span] : [])),
  );
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  const vao = roadRecords(gl);
  const count = records.length / ROAD_STRIDE;
  return (programs.cables = { from, vao, buffer, tile, unitMeters: metersPerUnit(tile), count });
}

export type LineFrame = Pick<
  RoadFrame,
  'view' | 'grid' | 'labelGrid' | 'moon' | 'weather' | 'lighting' | 'strength'
>;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Set up for lines over the frame, then draw what `each` asks for. Leaves blending off. */
function linePass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  road: RoadTarget,
  targets: CellTargets,
  theme: ThemeResources,
  frame: LineFrame,
  strength: number,
  each: (
    draw: (
      matrix: number[],
      unitMeters: number,
      records: { vao: WebGLVertexArrayObject | null; count: number },
    ) => void,
  ) => void,
): void {
  const { view, grid, labelGrid, weather, lighting } = frame;
  const { dpr } = view;
  const rail = classId('rail') * 3;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      u_size: [view.width, view.height],
      u_dpr: dpr,
      u_detail: bandVisibility(UTILITY_DETAIL_ZOOM, view.camera.zoom),
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_covers: COVERS,
      u_cable: theme.uniforms.fixtures.slice(7 * 3, 8 * 3),
      u_rail: Array.from(theme.map.tables.colors.slice(rail, rail + 3)),
      u_accent: theme.uniforms.accent,
      u_strength: strength * (1 - LINES.mist * Math.min(1, weather.mist ?? 0)),
      u_lamps: lighting.u_lampShow * clamp01((1 - lighting.u_daylight - 0.25) / 0.55),
      u_daylight: lighting.u_daylight,
      u_noonLift: theme.uniforms.noonLift,
      u_moon: frame.moon,
      u_outside: ROAD_LOOK.outside * dpr,
      u_scale: ROAD_LOOK.scale * dpr,
      u_road: road.texture,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_light: targets.lightTex,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  // The canvas keeps its own alpha.
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  each((matrix, unitMeters, { vao, count }) => {
    const place = roadPlace(matrix, targets, view, grid);
    setChangedUniforms(
      program,
      { u_place: place, u_perMeter: place[0] / unitMeters },
      programs.fullUniforms,
    );
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * LINE_STEPS + 2, count);
  });
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}

/** The railway tracks, over the streets and under the ink. */
export function railPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  road: RoadTarget,
  targets: CellTargets,
  theme: ThemeResources,
  frame: LineFrame,
  placement: GridPlacement,
  layers: RoadLayers,
): void {
  const found = (['region', 'tiles'] as const).flatMap((layer) =>
    layers[layer].flatMap(({ tile, mesh }) => {
      const roads = layer === 'region' ? mesh.region.roads : mesh.roads;
      return roads?.rails ? [{ tile, unitMeters: roads.unitMeters, rails: roads.rails }] : [];
    }),
  );
  if (!found.length || frame.strength <= 0) return;
  linePass(gl, programs, program, road, targets, theme, frame, frame.strength, (draw) => {
    for (const { tile, unitMeters, rails } of found)
      draw(placement.tileMatrix(tile), unitMeters, rails);
  });
}

/** The utility cables, over everything on the ground. */
export function cablePass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  road: RoadTarget,
  targets: CellTargets,
  theme: ThemeResources,
  frame: LineFrame,
  placement: GridPlacement,
  fixtures: readonly StreetFixture[],
): void {
  const strength = (frame.strength * utilityOpacity(frame.view.camera.zoom)) / 255;
  if (strength <= 0) return;
  const cables = cableBuffer(gl, programs, fixtures);
  if (!cables.count) return;
  linePass(gl, programs, program, road, targets, theme, frame, strength, (draw) =>
    draw(placement.tileMatrix(cables.tile), cables.unitMeters, cables),
  );
}
