import { FINE_CELL_WIDTH } from './density';
import { bindFrame } from './scene';
import type { Cloudburst } from './life/cloudburst';
import type { FloodView } from './life/flood';
import type { Ripple } from './life/cursor-effects';
import { cursorUniforms, type CursorWind } from './life/cursor-wind';
import {
  throng,
  type ThrongFieldPool,
  type ThrongGuardFactory,
  type ThrongPayload,
} from './life/throng';
import { LIFE_AGENT_MASK } from './life/turn-signals';
import type { ProcessionRoute, RainKind } from '@atlas/shared';
import { project } from './camera';
import type { FolklorePacket } from './life/folklore';
import { EMPTY_FOLKLORE } from './life/folklore-config';
import type { CarnivalUniforms } from './life/carnival-boost';
import type { CandleFlareUniforms } from './life/candle-flare';
import type { RainFall } from './life/shelter';
import type { SignalOffsets } from './life/signals';
import type { FogLies } from './life/street-fog';
import type { cropTint } from './glyphs/select';

export type CropPass = { stage: number; progress: number } & ReturnType<typeof cropTint>;
/** Always write every crop uniform, including identity pigments after calendar removal. */
const cropUniforms = (crop: CropPass | null) => ({
  u_cropStage: crop?.stage ?? -1,
  u_cropProgress: crop?.progress ?? 0,
  u_cropTint: crop?.tint ?? [1, 1, 1],
  u_cropWaterTint: crop?.waterTint ?? [1, 1, 1],
  u_farmlandClass: classId('farmland'),
});
import { hauntUniforms, createHauntUniformScratch } from './folklore-pass';
/**
 * The frame's passes (ARCHITECTURE.md §3): the cell pass rasterizes tiles into one pixel per
 * cell, the overlay places labels on the cell grid, the select pass picks each cell's glyph, and
 * the glyph pass draws the glyphs at full resolution. The life pass puts the life layer's agents
 * on the grid every frame.
 */
import { characterWidth } from './characters';
import { screenArea, metersPerCssPx, type View, type Grid, type GridPlacement } from './grid';
import { isFocused, normalizeFocus } from './focus';
import type { GridPlacement as PickingGrid } from './picking';
export { placeGrid, metersPerCssPx, type View, type Grid, type GridPlacement } from './grid';
import { setUniforms } from './program-info';
import {
  bandVisibility,
  CLASS_ZOOM,
  MOST_TREE_SPECIES,
  SEASON_ZOOM,
  windowShares,
  ZOOM_FADE,
} from '@atlas/shared';
import {
  classDepths,
  classId,
  classVisibility,
  crownSurfaces,
  groundFlags,
  groundDepth,
  TIER_STEP,
} from './classes';
import {
  roadMask,
  seeThroughMask,
  SHADOW,
  standingClasses,
  SUB,
  subcellAreas,
} from './glyphs/select';
import { risen } from './life/river-look';
import type { Programs, ThemeResources } from './gpu-context';
import { glyphProgram } from './gpu-context';
import {
  copyRaster,
  drawCrowns,
  drawBanks,
  drawGround,
  uploadLife,
  uploadEffectClocks,
  uploadFixtures,
  uploadSignalLights,
  uploadLights,
  uploadOverlay,
  type CellTargets,
  type GL,
  type TileMesh,
  setChangedUniforms,
} from './gpu';
import {
  createOverlay,
  packOverlay,
  resetOverlay,
  placeLabels,
  rotatedLabelVertices,
  overlayCoversPoint,
  type LabelCandidate,
  type Overlay,
} from './labels';
import { labelScreenArea } from './label-candidates';
import { labelIntersectsArea, type Box, type LabelLayout } from './label-layout';
import type { LabelMemory, LabelMemoryEntry, LabelOrderKey } from './label-stability';
import { cellBits, windowShareUniform } from './life/config';
import { LIFE_OCCLUDERS } from './life/surface-visibility';
import { packLife, type LifeGrid } from './life/draw';
import { EffectClocks } from './life/effect-clocks';
import type { FrameProfiler } from './profile';
import {
  packBeams,
  packBrakeGlow,
  packCandles,
  packLights,
  packTorches,
  packWands,
  createConePackingScratch,
  type ConePackingScratch,
  type LightGrid,
  type VisibleLamp,
} from './life/lights';
import type { WakePoint } from './life/drifts';
import type { Washed } from './life/dust';
import type { MudView } from './life/mud';
import type { TrailPoint } from './life/mist';
import type { VisibleAgent } from './life/simulate';
import type { Sun } from './life/sun';
import type { WindNow } from './life/wind';
import type { YearNow } from './life/year';
import type { Shed } from './storm/carpet';
import type { Theme } from './theme';
import {
  packFixtures,
  createFixturePackingScratch,
  type FixturePackingScratch,
  packSignalLights,
  SIGNAL_POOL,
  updateFixtureSignals,
  type PackedFixtures,
  type StreetFixture,
  type FixtureVisibility,
  type PalayState,
  FixtureSight,
  cullFixtures,
} from './life/fixtures';
import type { TileId } from './tiles';

const depths = classDepths();
const grounds = groundFlags();
const groundsDepth = groundDepth();
const crownClass = classId('tree_crown');
const crownSurfaceClasses = crownSurfaces();
/** For a year in which every tree has its leaves. */
const NONE_BARE = new Array<number>(4 * MOST_TREE_SPECIES).fill(0);
const crownOverDepth = depths[classId('road_major')]! - TIER_STEP * 0.05;
/** The water fish swim in: rivers and ponds. */
const fishWater = [classId('water_river'), classId('water_area')];
const seeThrough = seeThroughMask();
const roads = roadMask();
const areas = subcellAreas();
export const lifeCellBits = cellBits();

/** A tile to draw and its mesh. */
export type TileDraw = { tile: TileId; mesh: TileMesh };

type CrownDraw = { mesh: TileMesh; matrix: number[] };
/** The crowns to draw for a tile array, and the matrix inputs they were worked out for. */
const crownsOf = new WeakMap<readonly TileDraw[], { key: number[]; drawn: CrownDraw[] }>();

/** Matrices don't change for a sub-cell shift. Tile arrays are replaced when meshes change. */
export function prepareCrowns(
  tiles: readonly TileDraw[],
  view: View,
  placement: GridPlacement,
  cols: number,
  rows: number,
) {
  const { grid } = placement;
  const key = [
    view.camera.zoom,
    view.dpr,
    grid.originCol,
    grid.originRow,
    view.cellDev.w,
    view.cellDev.h,
    cols,
    rows,
  ];
  const old = crownsOf.get(tiles);
  if (old && key.every((k, i) => k === old.key[i])) return old.drawn;
  const drawn = tiles
    .filter(({ mesh }) => mesh.crowns.count > 0)
    .map(({ tile, mesh }) => ({ mesh, matrix: placement.tileMatrix(tile) }));
  crownsOf.set(tiles, { key, drawn });
  return drawn;
}

const overlays = new WeakMap<
  CellTargets,
  {
    overlay: Overlay;
    packed: Uint8Array;
    memory: LabelMemory;
    rendered: Map<number, LabelLayout>;
    next: Map<number, LabelLayout>;
    changed: boolean;
    order: LabelOrderKey[];
  }
>();
function overlayBuffers(targets: CellTargets) {
  let buffers = overlays.get(targets);
  if (!buffers) {
    const overlay = createOverlay(targets.labelCols, targets.labelRows);
    buffers = {
      overlay,
      packed: new Uint8Array(overlay.glyphs.length * 4),
      memory: new Map(),
      rendered: new Map(),
      next: new Map(),
      changed: true,
      order: [],
    };
    overlays.set(targets, buffers);
  }
  resetOverlay(buffers.overlay);
  return buffers;
}

/** Read the previous acceptance without resetting its glyphs, collision boxes or slots. */
export const labelMemory = (
  targets: CellTargets,
): ReadonlyMap<number, LabelMemoryEntry> | undefined => overlays.get(targets)?.memory;

export const forgetLabelPlacement = (targets: CellTargets): void => {
  overlays.delete(targets);
};

/** Move durable acceptance only; replacement textures need fresh layout/upload state. */
export function transferLabelPlacement(from: CellTargets, to: CellTargets): void {
  const memory = labelMemory(from);
  if (memory) {
    const replacement = overlayBuffers(to).memory;
    for (const [id, entry] of memory) replacement.set(id, { ...entry });
  }
  forgetLabelPlacement(from);
}

/** Whether the latest overlay pass uploaded label geometry. */
export const labelOverlayChanged = (targets: CellTargets): boolean =>
  overlays.get(targets)?.changed ?? false;

const sameBox = (a: Box, b: Box) =>
  a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

function sameLayout(a: LabelLayout, b: LabelLayout): boolean {
  return (
    a.slot === b.slot &&
    a.label.text === b.label.text &&
    a.label.col === b.label.col &&
    a.label.row === b.label.row &&
    a.label.vis === b.label.vis &&
    (a.slot !== -1 || (b.slot === -1 && a.angle === b.angle)) &&
    sameBox(a.box, b.box) &&
    sameBox(a.collision, b.collision) &&
    sameBox(a.textBounds, b.textBounds)
  );
}

/** Retained placements outside the viewport stay in memory but not the accessible list. */
export function labelsInView(
  targets: CellTargets,
  view: View,
  grid: Grid,
  placed: readonly LabelCandidate[],
  out: LabelCandidate[] = [],
): LabelCandidate[] {
  out.length = 0;
  const bounds = overlays.get(targets)?.overlay.placements;
  const area = labelScreenArea(view, grid);
  for (const label of placed) {
    const box = bounds?.get(label.id);
    if (box !== undefined && labelIntersectsArea(box, area)) out.push(label);
  }
  return out;
}

export function labelsCoverPoint(
  targets: CellTargets,
  point: readonly [number, number],
  dpr: number,
  grid: PickingGrid,
): boolean {
  const overlay = overlays.get(targets)?.overlay;
  return (
    !!overlay &&
    overlayCoversPoint(
      overlay,
      point[0] * dpr + grid.shiftX,
      point[1] * dpr + grid.shiftY,
      grid.cellWidth,
      grid.cellHeight,
    )
  );
}

/**
 * Rasterize the region's own features (from their coarser tiles) and then the view's tiles into
 * the cell targets, once per cell and once at `SUB` samples per cell.
 */
export function cellPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  view: View,
  placement: GridPlacement,
  layers: { region: readonly TileDraw[]; tiles: readonly TileDraw[] },
  /** How high the rivers stand (life/year.ts `YearNow.river`). */
  river = 0,
) {
  const { cols, rows } = targets;
  const { camera } = view;
  const program = programs.cell;
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.useProgram(program.program);
  setUniforms(program, {
    u_depth: depths,
    u_ground: grounds,
    u_groundDepth: groundsDepth,
    u_vis: classVisibility(camera.zoom),
    u_zoom: view.detailZoom,
    u_roadMask: roads,
    u_origin: [placement.grid.originCol, placement.grid.originRow],
    u_crownClass: crownClass,
    u_wind: 0,
    u_river: river,
    u_flood: risen(river),
    // Bind separate cached textures even during the base draw: no framebuffer feedback.
    u_crownBaseClass: targets.classTex,
    u_crownBaseAttr: targets.attrTex,
  });
  const matrices = layers.tiles.map(({ tile }) => placement.tileMatrix(tile));
  const regionMatrices = layers.region.map(({ tile }) => placement.tileMatrix(tile));
  const drawFlat = () => {
    layers.region.forEach(({ mesh }, i) => {
      setUniforms(program, {
        u_matrix: regionMatrices[i]!,
        u_surfaceScale:
          mesh.region.fills.surfaceScale !== undefined
            ? [mesh.region.fills.surfaceScale, 1 / 32767]
            : [1, 1],
      });
      drawGround(gl, mesh.region);
    });
    layers.tiles.forEach(({ mesh }, i) => {
      setUniforms(program, {
        u_matrix: matrices[i]!,
        u_surfaceScale:
          mesh.fills.surfaceScale !== undefined ? [mesh.fills.surfaceScale, 1 / 32767] : [1, 1],
      });
      drawGround(gl, mesh);
      if (river !== 0 && mesh.banks) {
        setUniforms(program, { u_surfaceScale: [1, 1] });
        drawBanks(gl, mesh, river);
      }
    });
  };
  const begin = (fbo: WebGLFramebuffer, width: number, height: number, sub: [number, number]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, width, height);
    for (let i = 0; i < 3; i++) gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]);
    gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1, 0);
    setUniforms(program, { u_sub: sub });
  };

  // Everything but the tree crowns, which the crown pass adds (and moves) over this base.
  begin(targets.base.fbo, cols, rows, [1, 1]);
  drawFlat();
  // The same ground again at SUB samples per cell, for sub-cell edges (select pass).
  const { subBase } = targets;
  begin(subBase.fbo, subBase.width, subBase.height, [SUB.cols, SUB.rows]);
  drawFlat();
  gl.bindVertexArray(null);
  gl.disable(gl.DEPTH_TEST);
}

/**
 * Draw the tree crowns over the cell pass (kept in `targets.base` and `subBase`, without them):
 * copy the base into the live targets and draw each tile's crowns on top, swaying in the wind
 * at `time` in the `wind` (the cell shader; its strength is 0 with reduced motion). It runs after every cell pass
 * and, while the wind blows through crowns on screen, every animated frame; where a crown has
 * swung away, the base shows what is under it. The `bare` ones are left out: whoever is under them
 * is seen (species.ts `bareTrees`).
 */
export function crownPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  view: View,
  placement: GridPlacement,
  tiles: readonly TileDraw[],
  time: number,
  wind: WindNow,
  cursor?: CursorWind,
  bare?: readonly number[],
) {
  const { cols, rows, base, subBase, sub } = targets;
  const program = programs.cell;
  copyRaster(gl, base.fbo, targets.cellFbo, cols, rows);
  copyRaster(gl, subBase.fbo, sub.fbo, sub.width, sub.height);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.useProgram(program.program);
  setUniforms(program, {
    u_depth: depths,
    u_ground: grounds,
    u_groundDepth: groundsDepth,
    u_vis: classVisibility(view.camera.zoom),
    u_zoom: view.detailZoom,
    u_roadMask: roads,
    u_origin: [placement.grid.originCol, placement.grid.originRow],
    u_crownClass: crownClass,
    u_time: time,
    u_crownSurfaces: crownSurfaceClasses,
    u_crownOverDepth: crownOverDepth,
    u_wind: wind.strength,
    u_windDir: wind.dir,
    ...cursorUniforms(cursor),
    u_grid: [cols, rows],
    u_bare: bare?.length ? bare : NONE_BARE,
  });
  // Only the tiles with crowns are drawn, and their matrices are worked out once for both grids.
  const drawn = prepareCrowns(tiles, view, placement, cols, rows);
  const draw = (fbo: WebGLFramebuffer, width: number, height: number, sample: [number, number]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, width, height);
    const underlying = fbo === targets.cellFbo ? base : subBase;
    setUniforms(program, {
      u_sub: sample,
      u_crownBaseClass: underlying.classTex,
      u_crownBaseAttr: underlying.attrTex,
    });
    for (const { mesh, matrix } of drawn) {
      setUniforms(program, { u_matrix: matrix });
      drawCrowns(gl, mesh);
    }
  };
  draw(targets.cellFbo, cols, rows, [1, 1]);
  draw(sub.fbo, sub.width, sub.height, [SUB.cols, SUB.rows]);
  gl.bindVertexArray(null);
  gl.disable(gl.DEPTH_TEST);
}

/** Whether any of `tiles` has tree crowns to sway. */
export const hasCrowns = (tiles: readonly TileDraw[]): boolean =>
  tiles.some(({ mesh }) => mesh.crowns.count > 0);

/**
 * Place the names whose zoom band reaches the camera zoom (labels.ts) on the label grid
 * (`placement`) and upload them to the overlay texture. Returns the labels placed.
 * Focus-only passes skip uploads when rendered IDs, slots and text geometry stay the same.
 */
export function overlayPass(
  gl: GL,
  targets: CellTargets,
  themeRes: ThemeResources,
  view: View,
  placement: GridPlacement,
  candidates: readonly LabelCandidate[],
  { streetText }: Programs,
  focus: readonly number[] = [],
  commitMemory = true,
): LabelCandidate[] {
  const { labelDev } = view;
  const buffers = overlayBuffers(targets);
  const { overlay, packed, memory, rendered, next } = buffers;
  const area = screenArea(view, placement.grid, view.labelDev);
  const glyphs = themeRes.label.atlas;
  const glyphIndex = (char: string) => {
    const index = glyphs.index(char);
    return index === 0 ? undefined : index;
  };

  const placed = placeLabels(
    overlay,
    candidates,
    glyphIndex,
    area,
    labelDev.h / labelDev.w,
    {
      memory,
      focus,
      commitMemory,
      screen: labelScreenArea(view, placement.grid),
      order: buffers.order,
    },
    next,
  );
  // Focus priority may change the iteration order while every rendered label stays put.
  // Keep this snapshot separate from durable memory, which focus never commits.
  buffers.changed = commitMemory || next.size !== rendered.size;
  if (!buffers.changed) {
    for (const [id, layout] of next) {
      const previous = rendered.get(id);
      if (!previous || !sameLayout(layout, previous)) {
        buffers.changed = true;
        break;
      }
    }
  }
  if (!buffers.changed) return placed;
  buffers.rendered = next;
  buffers.next = rendered;
  uploadOverlay(gl, targets, packOverlay(overlay, packed));
  // Most views have no rotated names, before or after: nothing to upload.
  if (overlay.rotated.length > 0 || streetText.count > 0) {
    const vertices = rotatedLabelVertices(overlay.rotated, labelDev.w, labelDev.h);
    streetText.count = vertices.length / 5;
    gl.bindBuffer(gl.ARRAY_BUFFER, streetText.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
  }
  return placed;
}

/** Highlight state for the select pass, as id-buffer indices (0 = none). */
export type Highlights = {
  hover: number;
  selected: number;
  highlight: Uint32Array;
  highlightCount: number;
};

/**
 * Pick each cell's glyph from its class and neighbors. `wind` blows over the grass, trees, and
 * water (its strength is 0 with reduced motion).
 */
export function selectPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  themeRes: ThemeResources,
  view: View,
  grid: Grid,
  time: number,
  highlights: Highlights,
  wind: WindNow,
  sun: Sun | null = null,
  shadows = true,
  crop: CropPass | null = null,
  cursor?: CursorWind,
  /** The frame's lighting (`frameLighting`), shared with the glyph pass; grass ink follows it. */
  lighting: FrameLighting = NOON,
  /** Whether water reads its depth (quality.ts `waterDetail`). */
  waterDepth = false,
  /** 0–1: how much of the ground's and the roofs' shade is left to the cells (shadows.ts). */
  cellShade = 1,
) {
  const { tables } = themeRes.map;
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.glyphFbo);
  // The glyphs and the cell light (shadeTex) together.
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.viewport(0, 0, targets.cols, targets.rows);
  gl.useProgram(programs.select.program);
  const selectUniforms: Record<string, unknown> = {
    u_class: targets.classTex,
    u_baseClass: targets.base.classTex,
    u_baseAttr: targets.base.attrTex,
    u_baseId: targets.base.idTex,
    u_shadows: shadows,
    u_cellShade: cellShade,
    u_waterDepth: waterDepth,
    ...cropUniforms(crop),
    u_attr: targets.attrTex,
    u_id: targets.idTex,
    u_table: themeRes.map.tableTex,
    u_kind: tables.kinds,
    u_count: tables.counts,
    u_connect: tables.connects,
    u_origin: [grid.originCol, grid.originRow],
    u_time: time,
    u_wind: wind.strength,
    u_windDir: wind.dir,
    ...cursorUniforms(cursor),
    u_zoom: view.detailZoom,
    u_seeThrough: seeThrough,
    u_pavingVisible: bandVisibility(CLASS_ZOOM.paving, view.camera.zoom) > 0,
    u_roadMask: roads,
    u_cellAspect: view.cellDev.h / view.cellDev.w,
    u_fine: view.cellDev.w / view.dpr < FINE_CELL_WIDTH,
    u_hover: highlights.hover,
    u_selected: highlights.selected,
    u_highlight: highlights.highlight,
    u_highlightCount: highlights.highlightCount,
    u_subClass: targets.sub.classTex,
    u_subAttr: targets.sub.attrTex,
    u_subId: targets.sub.idTex,
    u_area: areas,
    ...sunUniforms(view, sun),
    ...lighting,
    // Unbound samplers still need a valid texture; the flags say they hold nothing.
    u_light: lighting.u_light ?? targets.lightTex,
    u_effectClocks: lighting.u_effectClocks ?? targets.lightTex,
  };
  setChangedUniforms(programs.select, selectUniforms, programs.fullUniforms);
  // Only cells on screen, partly or whole, and one more each side: the margin a pan
  // window keeps beyond them is selected once it comes into view.
  const area = screenArea(view, grid);
  const left = Math.max(0, area.left - 2),
    top = Math.max(0, area.top - 2);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(
    left,
    top,
    Math.max(0, Math.min(targets.cols, area.right + 2) - left),
    Math.max(0, Math.min(targets.rows, area.bottom + 2) - top),
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.SCISSOR_TEST);
}

/**
 * The frame's lighting uniforms, worked out once a drawn frame (after Life, the lights and their
 * effect clocks, before select): the time of day, the streetlights' texture and fade-in, the
 * candle clocks, haunted lamps and a candle flare, and the clouds. The select pass thins grass ink
 * by them; the glyph pass lights its colours by the same values.
 */
export function frameLighting(
  programs: Programs,
  targets: CellTargets,
  view: View,
  grid: Grid,
  reducedMotion: boolean,
  daylight: number,
  weather: Weather,
  lampShow: number,
  lifeTime: number,
  folklore: FolklorePacket = EMPTY_FOLKLORE,
  candleFlare?: CandleFlareUniforms,
) {
  return {
    u_daylight: daylight,
    u_lampDay: weather.lampDay ?? daylight,
    u_lampShow: lampShow,
    u_lifeTime: lifeTime,
    u_shimmer: !reducedMotion,
    u_light: targets.lightTex as WebGLTexture | undefined,
    u_effectClocks: (targets.effectClockTex ?? targets.lifeTex) as WebGLTexture | undefined,
    u_hasEffectClocks: targets.effectClockTex !== undefined,
    ...hauntUniforms(
      folklore,
      view,
      grid,
      !reducedMotion,
      (programs.folkloreUniforms ??= createHauntUniformScratch()),
    ),
    u_candleFlare: reducedMotion ? [0, 0, 0, -1] : (candleFlare?.center ?? [0, 0, 0, -1]),
    u_candleFlareRadius: candleFlare?.radius ?? [1, 1],
    u_cloudCover: weather.cloudCover ?? 0,
    u_cloudSeed: weather.cloudSeed ?? 0,
    u_cloudDetail: weather.cloudDetail ?? false,
    u_meterOrigin: weather.meterOrigin ?? [0, 0],
    u_meterStep: weather.meterStep ?? [0, 0],
    u_cloudOffset: weather.cloudOffset ?? [0, 0],
  };
}
/** What the glyph pass makes of the surfaces (surfaces.ts) that will be drawn over it this frame. */
export type GlyphCover = {
  /** 0–1: how far they have come in. */
  strength: number;
  /** `cellBits`, with the share of its own glyphs each class keeps in the top bits (`KEEP_SHIFT`). */
  cellBits: Int32Array;
  /** The classes' fills with the streets lit up (roads.ts `streetFills`); absent: the theme's. */
  fillColors?: Float32Array;
  fills?: Float32Array;
};

export type FrameLighting = ReturnType<typeof frameLighting>;

/** A clear noon with no lamps: open grass keeps its resting ink (glyphs/select.ts LIGHT_INK). */
const NOON: FrameLighting = {
  u_daylight: 1,
  u_lampDay: 1,
  u_lampShow: 0,
  u_lifeTime: 0,
  u_shimmer: false,
  u_light: undefined,
  u_effectClocks: undefined,
  u_hasEffectClocks: false,
  ...createHauntUniformScratch(),
  u_candleFlare: [0, 0, 0, -1],
  u_candleFlareRadius: [1, 1],
  u_cloudCover: 0,
  u_cloudSeed: 0,
  u_cloudDetail: false,
  u_meterOrigin: [0, 0],
  u_meterStep: [0, 0],
  u_cloudOffset: [0, 0],
};

/** The way toward the sun in world cells' axes (x east, y south) and its altitude's tangent. */
export function sunVector(sun: Sun | null): [number, number, number] {
  const az = ((sun?.azimuth ?? 0) * Math.PI) / 180;
  const tan = sun ? Math.tan((Math.max(sun.altitude, 1) * Math.PI) / 180) : 0;
  return [Math.sin(az), -Math.cos(az), tan];
}

/**
 * The select pass's sun (glyphs/select.ts shadowAmount): the way toward it in world cells' axes
 * (x east, y south) and the tangent of its altitude (0: no sun), a cell's size in meters at the
 * view's center, the cells a meter toward the sun moves, and a penumbra ray's offset across the
 * sun line (`SHADOW.spread` cell widths) in cells.
 */
export function sunUniforms(view: View, sun: Sun | null) {
  const { cellDev, dpr } = view;
  const metersPerPx = metersPerCssPx(view.camera);
  const [x, y, tan] = sunVector(sun);
  const meters = [(cellDev.w / dpr) * metersPerPx, (cellDev.h / dpr) * metersPerPx] as const;
  const across = SHADOW.spread * meters[0];
  return {
    u_sun: [x, y, tan],
    u_cellMeters: meters,
    u_sunStep: [x / meters[0], y / meters[1]],
    u_sunSide: [(-y * across) / meters[0], (x * across) / meters[1]],
  };
}

const RIPPLE_SLOTS = 4;
const rippleScratch = new Array<number>(RIPPLE_SLOTS * 3).fill(0);
/** Flat `u_ripples`, in a buffer reused between frames; empty slots hold zeros. */
export function rippleUniforms(ripples: Weather['ripples']) {
  for (let i = 0; i < RIPPLE_SLOTS; i++) {
    const ripple = ripples?.[i];
    for (let j = 0; j < 3; j++) rippleScratch[i * 3 + j] = ripple?.[j] ?? 0;
  }
  return rippleScratch;
}

/**
 * Each grid's texel buffers, reused between frames: the agents; the lights; and the streetlights
 * alone, kept while the grid stands still (beams go over a copy each frame). Kept per targets,
 * so they are the grid's size and never shared between two maps.
 */
type Texels = {
  clocks?: EffectClocks;
  clockUpload?: number;
  clockCandidates?: boolean;
  held?: { frame: object; inputs: readonly unknown[]; drawn: number };
  life: Uint8Array;
  /** What of it is uploaded, their shadows and wakes, and the rows that hold any (`uploadGround`). */
  ground?: Uint32Array<ArrayBuffer>;
  groundRows: readonly [number, number];
  /** The crowd last packed, for drawings/agents.ts. */
  crowd?: ThrongPayload;
  crowdMask?: Uint32Array;
  crowdCells?: number[];
  crowdPending?: boolean;
  owners: Uint32Array;
  revision: number;
  light: Uint8Array;
  lamps: Uint8Array | null;
  stampedVehicles: Uint8Array;
  stampedAgents?: readonly VisibleAgent[];
  beamCones: ConePackingScratch;
  brakeCones: ConePackingScratch;
};
const texelsOf = new WeakMap<CellTargets, Texels>();
const texels = (targets: CellTargets): Texels => {
  let found = texelsOf.get(targets);
  if (!found) {
    const size = targets.cols * targets.rows * 4;
    found = {
      life: new Uint8Array(size),
      groundRows: [targets.rows, 0],
      owners: new Uint32Array(size / 4),
      revision: 0,
      light: new Uint8Array(size),
      lamps: null,
      stampedVehicles: new Uint8Array(0),
      beamCones: createConePackingScratch(),
      brakeCones: createConePackingScratch(),
    };
    texelsOf.set(targets, found);
  }
  return found;
};

/** The CPU raster belonging to these targets, without allocating or resetting it. */
export const lifeRaster = (targets: CellTargets) => texelsOf.get(targets) ?? null;
export type LabelObstacle = { left: number; top: number; width: number; height: number };
/** Detached current collision footprints, including halos and rotated bounds. */
export function labelObstacles(
  targets: CellTargets | null | undefined,
  grid: Pick<Grid, 'shiftX' | 'shiftY'>,
  cell: { w: number; h: number },
  dpr: number,
): LabelObstacle[] {
  if (!targets || dpr <= 0) return [];
  return (overlays.get(targets)?.overlay.taken ?? []).map((b) => ({
    left: (b.left * cell.w - grid.shiftX) / dpr,
    top: (b.top * cell.h - grid.shiftY) / dpr,
    width: (b.width * cell.w) / dpr,
    height: (b.height * cell.h) / dpr,
  }));
}
/** A conservative label/halo guard, including rotated labels' collision bounds. */
export function labelCovers(targets: CellTargets, col: number, row: number): boolean {
  const overlay = overlays.get(targets)?.overlay;
  if (!overlay) return false;
  return overlay.taken.some(
    (box) =>
      col >= box.left && col < box.left + box.width && row >= box.top && row < box.top + box.height,
  );
}

/**
 * Upload what whoever moves leaves on the ground, their shadows and wakes: only the rows that hold
 * any, or did the last time.
 */
function uploadGround(gl: GL, targets: CellTargets, buffers: Texels) {
  const { cols, rows } = targets;
  const { buffer, byteOffset } = buffers.life;
  const all = new Uint32Array(buffer, byteOffset, cols * rows);
  const ground = (buffers.ground ??= new Uint32Array(all.length));
  let [first, end] = [rows, 0];
  for (let row = 0; row < rows; row++) {
    let any = 0;
    for (let i = row * cols; i < (row + 1) * cols; i++) {
      const texel = all[i]!;
      any |= ground[i] = (texel >>> 16) & LIFE_AGENT_MASK ? 0 : texel;
    }
    if (!any) continue;
    first = Math.min(first, row);
    end = row + 1;
  }
  const [from, to] = [Math.min(first, buffers.groundRows[0]), Math.max(end, buffers.groundRows[1])];
  buffers.groundRows = [first, end];
  if (from < to) uploadLife(gl, targets, new Uint8Array(ground.buffer), [from, to]);
}

/**
 * Put the agents on the cell grid (life/draw.ts), and upload their shadows while the `sun` is up,
 * and their wakes. Returns how many landed on the grid.
 */
export function lifePass(
  gl: GL,
  targets: CellTargets,
  themeRes: ThemeResources,
  theme: Theme,
  view: View,
  placement: GridPlacement,
  agents: readonly VisibleAgent[],
  sun?: Sun | null,
  profiler?: FrameProfiler,
  allowsGroundCell?: LifeGrid['allowsGroundCell'],
  /** Immutable paired agent/terrain frame; unchanged accepted worker frames may reuse it. */
  heldFrame?: object,
  speakers?: LifeGrid['speakers'],
  crowd?: {
    event: ProcessionRoute;
    progress: number;
    quality: number;
    guardFor?: ThrongGuardFactory;
    pool?: ThrongFieldPool;
    /** Absolute cells crowds may use (`grid.ts` `coreCells`), when the grid has a pan margin. */
    bounds?: { left: number; top: number; right: number; bottom: number };
  },
  /** Trail wakes behind moving boats (quality.ts `waterDetail`). */
  wakes = false,
): number {
  const { cols, rows } = targets;
  const buffers = texels(targets);
  // Target identity owns this cache. The frozen window (its projection; never the pan offset
  // inside it) and the paired frame own the ground guard, whose wrapper may be newly allocated
  // even when its terrain is unchanged. Crowd admission follows the screen's cells.
  const bounds = crowd?.bounds;
  const inputs = heldFrame
    ? [
        themeRes,
        theme,
        placement.toCell,
        placement.grid.originCol,
        placement.grid.originRow,
        view.camera.zoom,
        view.dpr,
        view.cellDev.w,
        view.cellDev.h,
        agents,
        sun,
        speakers,
        crowd?.event,
        crowd?.progress,
        crowd?.quality,
        bounds?.left,
        bounds?.top,
        bounds?.right,
        bounds?.bottom,
        wakes,
      ]
    : undefined;
  if (
    heldFrame &&
    !buffers.crowdPending &&
    buffers.held?.frame === heldFrame &&
    inputs!.every((value, i) => value === buffers.held!.inputs[i])
  )
    return buffers.held.drawn;
  buffers.held = undefined;
  const lifeTexels = buffers.life;
  const crowdPayload = crowd
    ? throng(
        crowd.event,
        crowd.progress,
        placement,
        cols,
        rows,
        view.camera.zoom,
        crowd.quality,
        crowd.guardFor,
        undefined,
        crowd.pool,
        crowd.bounds,
      )
    : undefined;
  buffers.crowdPending = crowdPayload?.pending;
  buffers.crowd = crowdPayload;
  if (crowdPayload?.cells.length) {
    buffers.crowdMask ??= new Uint32Array(cols * rows * 8);
    buffers.crowdCells ??= [];
  }

  if (buffers.stampedVehicles.length < agents.length)
    buffers.stampedVehicles = new Uint8Array(agents.length);
  const packStart = profiler?.time();
  buffers.clockCandidates = agents.some(
    ({ candle, effectClock }) => candle && effectClock !== undefined,
  );
  if (buffers.clockCandidates) buffers.clocks ??= new EffectClocks(cols * rows);
  const drawn = packLife(
    lifeTexels,
    {
      cols,
      rows,
      cellWidth: view.cellDev.w,
      cellHeight: view.cellDev.h,
      toCell: placement.toCell,
      allowsGroundCell,
      speakers,
      stampedVehicles: buffers.stampedVehicles,
    },
    agents,
    theme,
    (glyph) => themeRes.map.atlas.index(glyph),
    // Birds' shadows (like the map's, glyphs/select.ts shadowAmount).
    sun,
    themeRes.map.lifeGlyphs,
    {
      owners: buffers.owners,
      throng: crowdPayload,
      throngMask: buffers.crowdMask,
      throngCells: buffers.crowdCells,
      wakes,
    },
  );
  buffers.crowdPending = !!(crowdPayload?.pending || crowdPayload?.stampPending);
  // Birds may overwrite crowd texels; their real owner clears the crowd permission mask.
  if (buffers.crowdMask)
    for (const i of buffers.crowdCells ?? [])
      if (buffers.owners[i]) buffers.crowdMask.fill(0, i * 8, i * 8 + 8);
  buffers.stampedAgents = agents;
  buffers.revision++;
  if (packStart !== undefined) profiler!.add('pack', profiler!.time() - packStart);
  const uploadStart = profiler?.time();
  uploadGround(gl, targets, buffers);
  if (heldFrame) buffers.held = { frame: heldFrame, inputs: inputs!, drawn };
  if (uploadStart !== undefined) profiler!.add('upload', profiler!.time() - uploadStart);
  return drawn;
}

/**
 * Put the streetlights and floodlights, the moving vehicles' headlight beams and brake glow, and the
 * candles, flashlights and wands people carry on the cell grid (life/lights.ts) and upload them to the
 * light texture. The lamps are packed again only with `repack` (the grid moved, or they came on or
 * went) or when the grid's size changed.
 */
export function lightPass(
  gl: GL,
  targets: CellTargets,
  view: View,
  placement: GridPlacement,
  lamps: readonly VisibleLamp[],
  agents: readonly VisibleAgent[],
  repack: boolean,
  /** Adds a fire's light (fire/light.ts) and marks the cells a brownout has (power/pack.ts), once all else is packed. */
  mark?: (texels: Uint8Array, grid: LightGrid) => void,
  /** Whether vehicles throw light too, or only what people carry does. */
  headlights = true,
  /** `agents` as `lifePass` had them, if they have moved on since (life/glide.ts). */
  packed: readonly VisibleAgent[] = agents,
) {
  const { cols, rows } = targets;
  const grid = { cols, rows, toCell: placement.toCell, world: placement.world };
  const buffers = texels(targets);
  const lightTexels = buffers.light;
  if (!buffers.lamps) {
    buffers.lamps = new Uint8Array(cols * rows * 4);
    repack = true;
  }
  const lampTexels = buffers.lamps;
  if (repack) packLights(lampTexels, grid, lamps);
  lightTexels.set(lampTexels);
  if (headlights) packBeams(lightTexels, grid, agents, buffers.beamCones);
  if (headlights && buffers.stampedAgents === packed)
    packBrakeGlow(lightTexels, grid, agents, buffers.stampedVehicles, buffers.brakeCones);
  // A cell's size in meters at the view's center sizes the candles.
  const [cellMeters] = sunUniforms(view, null).u_cellMeters;
  const clocks = buffers.clocks;
  clocks?.begin();
  packCandles(lightTexels, grid, agents, 1 / cellMeters, clocks?.pool);
  packTorches(lightTexels, grid, agents, 1 / cellMeters, clocks?.pool);
  packWands(lightTexels, grid, agents, 1 / cellMeters, clocks?.pool);
  clocks?.finish();
  mark?.(lightTexels, grid);
  uploadLights(gl, targets, lightTexels);
  effectClockPass(gl, targets);
}

/** Also called in daylight when lighting is idle. Raster changes alone cause no upload. */
export function effectClockPass(gl: GL, targets: CellTargets) {
  const buffers = texelsOf.get(targets);
  const clocks = buffers?.clocks;
  if (clocks?.active) {
    if (!targets.effectClockTex || buffers!.clockUpload !== clocks.revision) {
      uploadEffectClocks(gl, targets, clocks.values);
      buffers!.clockUpload = clocks.revision;
    }
  } else {
    if (targets.effectClockTex) uploadEffectClocks(gl, targets, undefined);
    if (buffers && !buffers.clockCandidates) {
      buffers.clocks = undefined;
      buffers.clockUpload = undefined;
    }
  }
}

/** The weather over the map: how hard it rains (0–1), in which wind. */
export type Weather = {
  ripples?: readonly Ripple[];
  cursorWind?: CursorWind;
  rain: number;
  /** What kind of rain it is, and how much of the light it takes, 0–1 (life/showers.ts). */
  kind?: RainKind | undefined;
  gloom?: number;
  /** How wet the streets are, 0–1: they soak in the rain and dry slowly (life/rain.ts). */
  wet?: number;
  /** How far the rain has got under trees and roofs, 0–1, and how it falls (life/shelter.ts). */
  under?: number;
  fall?: RainFall;
  /** The water that stands in the low streets (life/flood.ts); absent while they are dry. */
  flood?: FloodView;
  /** Where the visitor's little clouds rain, besides (life/cloudburst.ts). */
  bursts?: readonly Cloudburst[];
  /** What has dried, flowers or is bare, and how high the rivers stand (life/year.ts). */
  year?: YearNow;
  /** The leaves on the ground that a storm took off the trees (storm/carpet.ts). */
  shed?: Shed | undefined;
  /** A storm carries leaves of its own over the map (storm/litter.ts). */
  littered?: boolean;
  wind: WindNow | null;
  /** How far the wind has carried its gusts, m (life/gusts.ts). */
  gustOffset?: readonly [number, number];
  fish?: boolean;
  detail?: boolean;
  cloudCover?: number;
  cloudSeed?: number;
  cloudDetail?: boolean;
  /** How dark the clouds' shadows may be here, 0–1; as dark as they are if it doesn't say. */
  cloudShadows?: number;
  meterOrigin?: readonly [number, number];
  meterStep?: readonly [number, number];
  cloudOffset?: readonly [number, number];
  /** Dawn mist, 0–1 (life/sky.ts `mistAmount`), zero where quality turns clouds off. */
  mist?: number;
  mistOffset?: readonly [number, number];
  mistDetail?: boolean;
  /** The same morning's fog over the fields (drawings/fog.ts), and how far it has crept, m. */
  fog?: number;
  /** How far the view's middle is in the shadow of the pack's mountain, 0–1 (mountain/horizon.ts). */
  shaded?: number;
  fogOffset?: readonly [number, number];
  /** Where it lies, for whoever only knows places (life/street-fog.ts); none while there is no fog. */
  fogLies?: FogLies | undefined;
  /** Where the visitor's cursor has cleared them (wildlife/mist-trail.ts). */
  mistTrail?: readonly TrailPoint[];
  /**
   * Which way the season's own wind blows, x east and y south, for the leaves that pile up along the
   * curbs (life/drifts.ts); not set where quality leaves them out.
   */
  lay?: readonly [number, number] | undefined;
  /** Where vehicles have just been through them (wildlife/leaf-wakes.ts). */
  leafWakes?: readonly WakePoint[];
  /**
   * How much dust lies beside the dirt roads, 0-1 (life/dust.ts): none where rain has washed it off,
   * and not set in a past year; and where the visitor's little clouds have.
   */
  dust?: number | undefined;
  washed?: readonly Washed[];
  /** What tires have brought from the dirt roads onto the pavement (wildlife/mud-tracks.ts). */
  mud?: MudView | undefined;
  /** Water depth, sun glints and wakes (quality.ts `waterDetail`). */
  waterFeatures?: boolean;
  /** The sun's glitter on water, 0–1 (life/sun.ts `sunGlint`); zero without `waterFeatures`. */
  sunGlint?: number;
  /** How much daylight the lamps go by (life/lamp-day.ts), 0–1; the sun's own without it. */
  lampDay?: number;
  /** Windows lit per group (life/config.ts `windowShareUniform`); a default share without it. */
  windowShare?: Float32Array;
  /** Which spell the rooms behind them are in (life/rooms.ts `roomSpell`). */
  windowSpell?: number;
};

const DEFAULT_WINDOW_SHARES = windowShareUniform(windowShares(0));

const fixturesOf = new WeakMap<
  CellTargets,
  {
    packed: PackedFixtures;
    fixtures: readonly StreetFixture[];
    atlas: ThemeResources['map']['atlas'];
    zoom: number;
    dpr: number;
    cellWidth: number;
    cellHeight: number;
    lightTexels: Uint8Array;
    lightScores: Float32Array;
    cols: number;
    rows: number;
    scratch: FixturePackingScratch;
    seasonal: boolean;
    /** Palay was packed, so the shader needs it. */
    palay: boolean;
    viewport: ReturnType<typeof screenArea>;
    /** Per cell, what a fixture written there reports when visible (`FixtureSight` bits). */
    sight: Uint16Array;
    palayKey: string;
  }
>();

/** Fixture visibility for `viewport`, from the sight bits recorded while packing. */
function updateFixtureSight(
  visibility: FixtureVisibility,
  sight: Uint16Array,
  cols: number,
  rows: number,
  viewport: ReturnType<typeof screenArea>,
) {
  let bits = 0;
  for (let r = Math.max(0, viewport.top); r <= Math.min(rows - 1, viewport.bottom); r++)
    for (let c = Math.max(0, viewport.left); c <= Math.min(cols - 1, viewport.right); c++)
      bits |= sight[r * cols + c]!;
  visibility.streetlights = (bits & FixtureSight.streetlights) !== 0;
  visibility.trafficSignals = (bits & FixtureSight.trafficSignals) !== 0;
  visibility.utilities = (bits & FixtureSight.utilities) !== 0;
  if (bits & FixtureSight.pedestrianSignals) visibility.pedestrianSignals = true;
  else delete visibility.pedestrianSignals;
  if ('palay' in visibility) visibility.palay = (bits & FixtureSight.palay) !== 0;
  const seasonal = visibility.seasonal;
  if (seasonal)
    for (const key of ['lanterns', 'bunting', 'installations', 'candles'] as const)
      if (key in seasonal) seasonal[key] = (bits & FixtureSight[key]) !== 0;
}

/** `SIGNAL_POOL` (life/fixtures.ts) in this view's px. */
export function signalPool({ camera, dpr }: View): [radius: number, ahead: number] {
  const perMeter = dpr / metersPerCssPx(camera);
  const least = SIGNAL_POOL.characters * characterWidth(camera.zoom) * dpr;
  return [Math.max(least, SIGNAL_POOL.radius * perMeter), SIGNAL_POOL.ahead * perMeter];
}

/** Reproject hardware only when geometry/grid changes; upload phase changes independently. */
export function fixturePass(
  gl: GL,
  targets: CellTargets,
  resources: ThemeResources,
  view: View,
  placement: GridPlacement,
  fixtures: readonly StreetFixture[],
  clock: number,
  repack: boolean,
  signalOffsets?: SignalOffsets,
  /** The palay along the roads; absent with Life off, and in a city without any. */
  palay?: PalayState,
): FixtureVisibility {
  let cache = fixturesOf.get(targets);
  const viewport = screenArea(view, placement.grid, view.cellDev);
  // Only a step of its state packs again, not every frame.
  const palayKey = palay ? `palay ${palay.key}` : '';
  if (
    repack ||
    !cache ||
    cache.palayKey !== palayKey ||
    cache.cols !== targets.cols ||
    cache.rows !== targets.rows ||
    cache.fixtures !== fixtures ||
    cache.atlas !== resources.map.atlas ||
    cache.zoom !== view.camera.zoom ||
    cache.dpr !== view.dpr ||
    cache.cellWidth !== view.cellDev.w ||
    cache.cellHeight !== view.cellDev.h
  ) {
    const area = viewport;
    const scratch = cache?.scratch ?? createFixturePackingScratch();
    const cells = targets.cols * targets.rows;
    const sight = cache?.sight.length === cells ? cache.sight.fill(0) : new Uint16Array(cells);
    const cols = targets.cols;
    // Only what can reach the window is projected (life/fixtures.ts `cullFixtures`).
    const a = placement.fromCell?.(0, 0),
      b = placement.fromCell?.(targets.cols, targets.rows);
    const packing =
      a && b
        ? cullFixtures(fixtures, [
            Math.min(a[0], b[0]),
            Math.min(a[1], b[1]),
            Math.max(a[0], b[0]),
            Math.max(a[1], b[1]),
          ])
        : fixtures;
    const packed = packFixtures(
      cache?.packed.texels.length === targets.cols * targets.rows * 4
        ? cache.packed.texels
        : new Uint8Array(targets.cols * targets.rows * 4),
      {
        cols: targets.cols,
        rows: targets.rows,
        cellWidth: view.cellDev.w,
        cellHeight: view.cellDev.h,
        toCell: placement.toCell,
        buntingProjection: {
          scale: `${view.camera.zoom}/${view.dpr}/${view.cellDev.w}/${view.cellDev.h}`,
          base: {
            key: `${view.dpr}/${view.cellDev.w}/${view.cellDev.h}`,
            scale: 2 ** (view.camera.zoom - (SEASON_ZOOM.bunting.min - ZOOM_FADE)),
            toCell: (lng, lat) => {
              const [x, y] = project(lng, lat, SEASON_ZOOM.bunting.min - ZOOM_FADE);
              return [(x * view.dpr) / view.cellDev.w, (y * view.dpr) / view.cellDev.h];
            },
          },
          toCell: (lng, lat) => {
            const [x, y] = project(lng, lat, view.camera.zoom);
            return [(x * view.dpr) / view.cellDev.w, (y * view.dpr) / view.cellDev.h];
          },
        },
        visible: (c, r, seen) => {
          if (seen) sight[r * cols + c]! |= seen;
          return c >= area.left && c <= area.right && r >= area.top && r <= area.bottom;
        },
      },
      packing,
      view.camera.zoom,
      (glyph) => resources.map.atlas.index(glyph),
      clock,
      scratch,
      signalOffsets,
      palay,
    );
    cache = {
      cols: targets.cols,
      rows: targets.rows,
      palayKey,
      packed,
      fixtures,
      atlas: resources.map.atlas,
      zoom: view.camera.zoom,
      dpr: view.dpr,
      cellWidth: view.cellDev.w,
      cellHeight: view.cellDev.h,
      lightTexels:
        cache?.lightTexels.length === targets.cols * targets.rows * 4
          ? cache.lightTexels
          : new Uint8Array(targets.cols * targets.rows * 4),
      lightScores:
        cache?.lightScores.length === targets.cols * targets.rows
          ? cache.lightScores
          : new Float32Array(targets.cols * targets.rows),
      scratch,
      seasonal: (packed.seasonalCells ?? 0) > 0,
      palay: (packed.palayCells ?? 0) > 0,
      viewport,
      sight,
    };
    fixturesOf.set(targets, cache);
    packSignalLights(
      cache.lightTexels,
      cache.packed,
      {
        cols: targets.cols,
        rows: targets.rows,
        cellWidth: view.cellDev.w,
        cellHeight: view.cellDev.h,
        dpr: view.dpr,
        pool: signalPool(view),
      },
      cache.lightScores,
    );
    uploadFixtures(gl, targets, cache.packed.texels);
    uploadSignalLights(gl, targets, cache.lightTexels);
  } else if (updateFixtureSignals(cache.packed, clock, signalOffsets))
    uploadFixtures(gl, targets, cache.packed.texels);
  if (
    viewport.left !== cache.viewport.left ||
    viewport.right !== cache.viewport.right ||
    viewport.top !== cache.viewport.top ||
    viewport.bottom !== cache.viewport.bottom
  ) {
    // An in-margin pan moves the viewport over the packed window without packing it again.
    updateFixtureSight(cache.packed.visibility, cache.sight, targets.cols, targets.rows, viewport);
    cache.viewport = viewport;
  }
  return cache.packed.visibility;
}

/** The standing classes of a theme's kind table (glyphs/select.ts standingClasses), once. */
const standingMasks = new WeakMap<Int32Array, Uint32Array>();
const standingOf = (kinds: Int32Array | undefined) => {
  if (!kinds) return new Uint32Array(2);
  let mask = standingMasks.get(kinds);
  if (!mask) standingMasks.set(kinds, (mask = standingClasses(kinds)));
  return mask;
};

/**
 * Draw the glyphs at full resolution: the map, and the life layer's agents over it, all lit for
 * the time of day (`daylight`, 0 night – 1 day).
 * `lampShow` is how far the streetlights (`lightPass`) have faded in at this zoom, 0–1.
 */
export function glyphPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  themeRes: ThemeResources,
  theme: Theme,
  view: View,
  grid: Grid,
  cover: GlyphCover | undefined,
  time: number,
  reducedMotion: boolean,
  daylight: number,
  weather: Weather = { rain: 0, wind: null },
  lampShow = 0,
  moon = 0,
  sun: Sun | null = null,
  focus = normalizeFocus(null),
  lifeTime = time,
  folklore: FolklorePacket = EMPTY_FOLKLORE,
  crop: CropPass | null = null,
  carnival?: CarnivalUniforms,
  candleFlare?: CandleFlareUniforms,
  /** The frame's lighting the select pass also got (`frameLighting`); worked out here if absent. */
  lighting: FrameLighting = frameLighting(
    programs,
    targets,
    view,
    grid,
    reducedMotion,
    daylight,
    weather,
    lampShow,
    lifeTime,
    folklore,
    candleFlare,
  ),
  /** Draw into this instead: the morph's snapshot of the last frame (morph.ts). */
  snapshot?: WebGLFramebuffer,
) {
  const { atlas, tables } = themeRes.map;
  const { cellDev } = view;
  const focused = isFocused(focus);
  const hasEffectClocks = targets.effectClockTex !== undefined;
  const program = glyphProgram(
    gl,
    programs,
    focused,
    hasEffectClocks,
    fixturesOf.get(targets)?.seasonal === true,
    fixturesOf.get(targets)?.palay === true || (weather.mist ?? 0) > 0,
  );
  bindFrame(gl, view);
  if (snapshot) gl.bindFramebuffer(gl.FRAMEBUFFER, snapshot);
  gl.useProgram(program.program);
  const glyphUniforms: Record<string, unknown> = {
    u_glyphs: targets.glyphTex,
    u_shade: targets.shadeTex,
    u_standing: standingOf(tables.kinds),
    u_atlas: themeRes.map.atlasTex,
    u_cell: [cellDev.w, cellDev.h],
    u_shift: [grid.shiftX, grid.shiftY],
    u_height: view.height,
    u_columns: atlas.columns,
    u_colors: tables.colors,
    ...cropUniforms(crop),
    u_fillColors: cover?.fillColors ?? tables.fillColors,
    u_fills: cover?.fills ?? tables.fills,
    u_background: theme.background.slice(0, 3),
    u_time: time,
    u_rippleCount: reducedMotion ? 0 : (weather.ripples?.length ?? 0),
    u_ripples: rippleUniforms(weather.ripples),
    u_pulse: reducedMotion ? [-1, -1] : [classId('marker_landmark'), classId('marker_heritage')],
    ...lighting,
    u_accent: themeRes.uniforms.accent,
    u_carnivalCount: reducedMotion ? 0 : (carnival?.count ?? 0),
    ...(carnival && { u_carnivalCenters: carnival.centers, u_carnivalAxes: carnival.axes }),
    ...cursorUniforms(reducedMotion ? undefined : weather.cursorWind),
    u_focus: focused,
    u_focusClasses: focus.mask,
    u_waterDetail: !!weather.detail && !reducedMotion,
    u_waterDepth: !!weather.waterFeatures,
    u_waterBank: themeRes.uniforms.waterBank,
    u_waterDeep: themeRes.uniforms.waterDeep,
    u_noonLift: themeRes.uniforms.noonLift,
    u_waterGlint: themeRes.uniforms.waterGlint,
    u_waterFoam: themeRes.uniforms.waterFoam,
    u_fish: !!weather.fish && !reducedMotion,
    u_fishWater: fishWater,
    u_waterGlyphs: themeRes.map.waterGlyphs,
    u_life: targets.lifeTex,
    u_subClass: targets.sub.classTex,
    u_subAttr: targets.sub.attrTex,
    u_subId: targets.sub.idTex,
    u_roofs: themeRes.uniforms.roofs,
    u_cellBits: cover?.cellBits ?? lifeCellBits,
    u_windowShare: weather.windowShare ?? DEFAULT_WINDOW_SHARES,
    u_origin: [grid.originCol, grid.originRow],
    u_attr: targets.attrTex,
    u_fixtures: targets.fixtureTex,
    u_fixturePaints: themeRes.uniforms.fixtures,
    u_signalGlow: (fixturesOf.get(targets)?.packed.signals.length ?? 0) > 0,
    u_signalLight: targets.signalLightTex,
    u_dpr: view.dpr,
    u_dither: view.cellDev.w / view.dpr < FINE_CELL_WIDTH ? Math.max(1, Math.floor(view.dpr)) : 0,
    u_covered: cover?.strength ?? 0,
    u_moon: moon,
    u_sunGlint: weather.sunGlint ?? 0,
    u_crownClass: classId('tree_crown'),
    u_crownSun: sun && sun.altitude > 0 ? sunVector(sun) : [-Math.SQRT1_2, -Math.SQRT1_2, 0.7],
    u_vehicleOccluders: LIFE_OCCLUDERS,
    u_awningPaints: themeRes.uniforms.awnings,
    u_rain: weather.rain,
    u_gloom: weather.gloom ?? weather.rain,
    u_mist: weather.mist ?? 0,
    u_mistOffset: weather.mistOffset ?? [0, 0],
    u_mistDetail: weather.mistDetail ?? false,
    u_mistCool: themeRes.uniforms.mistCool,
    u_mistWarm: themeRes.uniforms.mistWarm,
  };
  setChangedUniforms(program, glyphUniforms, programs.fullUniforms);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

/** Whole street words rotate in pixels, over the map and its unrotated labels. */
export function streetTextPass(
  gl: GL,
  programs: Programs,
  themeRes: ThemeResources,
  theme: Theme,
  view: View,
  grid: Grid,
) {
  const { streetText } = programs;
  if (!streetText.count) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
  gl.useProgram(programs.labels.program);
  setUniforms(programs.labels, {
    u_size: [view.width, view.height],
    u_shift: [grid.shiftX, grid.shiftY],
    u_cell: [themeRes.label.cellDev.w, themeRes.label.cellDev.h],
    u_columns: themeRes.label.atlas.columns,
    u_atlas: themeRes.label.atlasTex,
    u_color: themeRes.uniforms.label,
    u_background: theme.background.slice(0, 3),
  });
  gl.bindVertexArray(streetText.vao);
  gl.drawArrays(gl.TRIANGLES, 0, streetText.count);
  gl.bindVertexArray(null);
}
