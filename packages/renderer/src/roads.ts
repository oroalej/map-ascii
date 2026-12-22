/**
 * The road layer's CPU side (shaders/roads.ts): draws the tiles' road records (raster/roads.ts)
 * into a screen-size target when the view changes, and lays it over each frame. Loaded with the
 * ink layer, after the first frame, so it is outside the startup download.
 */
import type { ProgramInfo } from './program-info';
import { classId, groundClasses, markerClasses, MAX_CLASSES, type RenderClass } from './classes';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { INK_KEEP_SHIFT } from './life/config';
import { optionalProgram } from './optional-programs';
import type { FrameLighting, TileDraw, Weather } from './passes';
import { fullscreenVertex } from './shaders/fullscreen';
import {
  ROAD_LOOK,
  RoadCover,
  roadFragment,
  roadStripFragment,
  roadStripVertex,
} from './shaders/roads';

export { surfacePass } from './road-letters';
export { cablePass, linesProgram, railPass } from './lines';
export { shadowPass, shadowPrograms, shadowStrength } from './shadows';

export const ROADS = {
  /** The layer comes in over these zooms: sooner than the ink, which it needs. */
  zoom: [15, 15.25],
  /** Between these zooms a street goes from standing out by its fill to its real surface. */
  lift: [18.2, 16.8],
  /** How much of its paint thick mist hides. */
  mist: 0.75,
} as const;

/**
 * What streets are made of by rank, and the color of the characters in it: gravel, concrete, and
 * two of asphalt. Picked by rank for looks (SPEC.md §4): it says nothing about the real surface.
 */
const STUFF = [
  [0.41, 0.37, 0.32],
  [0.55, 0.51, 0.44],
  [0.33, 0.38, 0.46],
  [0.3, 0.3, 0.4],
];
const MARKS = [
  [0.76, 0.64, 0.5],
  [0.86, 0.78, 0.62],
  [0.48, 0.78, 0.95],
  [1, 0.68, 0.3],
];
/** A painted kerb's two bands, dark and bright. */
const BANDS = [
  [0.13, 0.13, 0.14],
  [0.95, 0.74, 0.16],
];

const ROAD_CLASSES: readonly RenderClass[] = ['road_minor', 'road_minor', 'road_mid', 'road_major'];

/** What each class does to a road under it. */
export function roadCovers(): Int32Array {
  const covers = new Int32Array(MAX_CLASSES);
  const set = (names: readonly RenderClass[], cover: number) => {
    for (const name of names) covers[classId(name)] = cover;
  };
  set(groundClasses, RoadCover.standing);
  set(['building_part', 'building_woodwork'], RoadCover.standing);
  set(['tree_crown'], RoadCover.over);
  set([...markerClasses, 'monument', 'tree', 'furniture', 'entrance'], RoadCover.cell);
  return covers;
}
export const COVERS = roadCovers();
/** The same once trees draw themselves over the streets (trees.ts). */
export const UNDER_TREES = COVERS.map((cover) => (cover === RoadCover.over ? 0 : cover));
export const ROAD_IDS = ROAD_CLASSES.map(classId);

/**
 * The ink layer's cell bits, with none of the streets' own glyphs kept, nor the tracks' once
 * `rails` are drawn as lines: this layer draws them.
 */
const bitsOf = [new WeakMap<Int32Array, Int32Array>(), new WeakMap<Int32Array, Int32Array>()];
export function roadCellBits(bits: Int32Array, rails = false): Int32Array {
  const known = bitsOf[Number(rails)]!;
  let out = known.get(bits);
  if (!out) {
    const drawn = [...ROAD_IDS, ...(rails ? [classId('rail')] : [])];
    out = bits.map((value, id) =>
      drawn.includes(id) ? value & ((1 << INK_KEEP_SHIFT) - 1) : value,
    );
    known.set(bits, out);
  }
  return out;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** 0–1: how strongly the layer draws at a camera zoom. */
export const roadStrength = (zoom: number) =>
  clamp01((zoom - ROADS.zoom[0]) / (ROADS.zoom[1] - ROADS.zoom[0]));

/** 0–1: how much the streets stand out by their fill at a zoom. */
export const roadLift = (zoom: number) =>
  clamp01((zoom - ROADS.lift[0]) / (ROADS.lift[1] - ROADS.lift[0]));

/** The glyph pass's fills (shaders/glyph.ts `fillOf`) in one array: pigment, then share. */
export function groundFills(fillColors: ArrayLike<number>, fills: ArrayLike<number>): Float32Array {
  const out = new Float32Array(MAX_CLASSES * 4);
  for (let id = 0; id < MAX_CLASSES; id++) {
    for (let c = 0; c < 3; c++) out[id * 4 + c] = fillColors[id * 3 + c] ?? 0;
    out[id * 4 + 3] = fills[id] ?? 0;
  }
  return out;
}

/** Tile units to device pixels, from a placement's tile matrix: scale and offset. */
export function roadPlace(
  matrix: ArrayLike<number>,
  targets: Pick<CellTargets, 'cols' | 'rows'>,
  view: Pick<View, 'cellDev'>,
  grid: Grid,
): [number, number, number, number] {
  const w = (targets.cols * view.cellDev.w) / 2,
    h = (targets.rows * view.cellDev.h) / 2;
  return [
    matrix[0]! * w,
    matrix[5]! * h,
    (matrix[12]! + 1) * w - grid.shiftX,
    (matrix[13]! + 1) * h - grid.shiftY,
  ];
}

export type RoadLayers = { region: readonly TileDraw[]; tiles: readonly TileDraw[] };
export type RoadTarget = {
  width: number;
  height: number;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** What it was last drawn for. */
  drawn?: { layers: RoadLayers; lng: number; lat: number; zoom: number };
};

function roadTarget(gl: GL, programs: Programs, { width, height }: View): RoadTarget {
  const old = programs.roads;
  if (old?.width === width && old.height === height) return old;
  if (old) releaseRoads(gl, old);
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return (programs.roads = { width, height, texture, framebuffer });
}

export function releaseRoads(gl: GL, target: RoadTarget): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

export type RoadPrograms = { strips: ProgramInfo; composite: ProgramInfo };

/** Both programs, once they have linked; the first asks submit them one after the other. */
export function roadPrograms(gl: GL, programs: Programs): RoadPrograms | undefined {
  const strips = optionalProgram(gl, programs, 'road-strips', roadStripVertex, roadStripFragment);
  if (!strips) return undefined;
  const composite = optionalProgram(gl, programs, 'roads', fullscreenVertex, roadFragment);
  return composite && { strips, composite };
}

/** Draw every road record into the target, unless it already holds this view of these tiles. */
export function roadStripPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  view: View,
  grid: Grid,
  placement: GridPlacement,
  layers: RoadLayers,
): RoadTarget {
  const target = roadTarget(gl, programs, view);
  const { lng, lat, zoom } = view.camera;
  const last = target.drawn;
  if (last?.layers === layers && last.lng === lng && last.lat === lat && last.zoom === zoom)
    return target;
  target.drawn = { layers, lng, lat, zoom };
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, view.width, view.height);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.useProgram(program.program);
  const { dpr } = view;
  setChangedUniforms(
    program,
    {
      u_size: [view.width, view.height],
      u_dpr: dpr,
      u_least: ROAD_LOOK.least.map((px) => px * dpr),
      u_outside: ROAD_LOOK.outside * dpr,
      u_scale: ROAD_LOOK.scale * dpr,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  for (const layer of ['region', 'tiles'] as const)
    for (const { tile, mesh } of layers[layer]) {
      const roads = layer === 'region' ? mesh.region.roads : mesh.roads;
      if (!roads) continue;
      const place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(
        program,
        { u_place: place, u_perMeter: place[0] / roads.unitMeters },
        programs.fullUniforms,
      );
      gl.bindVertexArray(roads.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, roads.count);
    }
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
  return target;
}

export type RoadFrame = {
  view: View;
  grid: Grid;
  labelGrid: Grid;
  /** Ground meters in a device pixel. */
  metersPerPx: number;
  time: number;
  moon: number;
  weather: Weather;
  lighting: FrameLighting;
  onDark: boolean;
  background: ArrayLike<number>;
  /** Whether trees will be drawn over it (trees.ts), rather than left to the cells. */
  trees: boolean;
  /** The streets' characters and slabs, once they draw (road-letters.ts). */
  surface?: WebGLTexture;
  /** 0–1: how far the layer has come in. */
  strength: number;
};

let fillsOf: { from: Float32Array; ground: Float32Array } | undefined;

/** Lay the roads over the glyph pass's frame. Leaves blending off, as the passes expect. */
export function roadPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  target: RoadTarget,
  targets: CellTargets,
  theme: ThemeResources,
  frame: RoadFrame,
): void {
  const { view, grid, labelGrid, weather, onDark } = frame;
  if (frame.strength <= 0) return;
  const { dpr } = view;
  const { atlas, atlasTex, tables } = theme.map;
  if (fillsOf?.from !== tables.fillColors)
    fillsOf = { from: tables.fillColors, ground: groundFills(tables.fillColors, tables.fills) };
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...frame.lighting,
      u_road: target.texture,
      u_outside: ROAD_LOOK.outside * dpr,
      u_scale: ROAD_LOOK.scale * dpr,
      u_perMeter: 1 / frame.metersPerPx,
      u_dpr: dpr,
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_ground: fillsOf.ground,
      u_covers: frame.trees ? UNDER_TREES : COVERS,
      u_roadClass: ROAD_IDS,
      u_background: Array.from(frame.background).slice(0, 3),
      u_paint: onDark ? [0.8, 0.79, 0.73] : [0.98, 0.97, 0.94],
      u_yellow: onDark ? [0.85, 0.64, 0.22] : [0.8, 0.55, 0.1],
      u_kerb: onDark ? [0.5, 0.49, 0.46] : [0.52, 0.5, 0.46],
      u_accent: theme.uniforms.accent,
      u_lift: roadLift(view.camera.zoom),
      u_strength: frame.strength,
      u_veil: Math.min(1, weather.mist ?? 0) * ROADS.mist,
      u_surface: frame.surface ?? target.texture,
      u_hasSurface: !!frame.surface,
      u_stuff: STUFF.flat(),
      u_marks: (onDark ? MARKS : STUFF).flat(),
      u_bands: BANDS.flat(),
      u_columns: atlas.columns,
      u_atlas: atlasTex,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_crowdMask: targets.crowdMaskTex,
      u_hasCrowdMask: !!targets.crowdMaskActive,
      u_noonLift: theme.uniforms.noonLift,
      u_moon: frame.moon,
      u_rain: weather.rain,
      u_time: frame.time,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  // The canvas keeps its own alpha.
  gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
