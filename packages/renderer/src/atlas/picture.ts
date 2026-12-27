import type { BloomTarget } from '../bloom';
import { clampCamera, fitZoom } from '../camera';
import { cellStep, stepCell } from '../density';
import { type CellTargets, createCellTargets, deleteCellTargets } from '../gpu';
import {
  type BootStage,
  createLabelGlyphs,
  createMapGlyphs,
  createPrograms,
  deleteLabelGlyphs,
  deleteMapGlyphs,
  type LabelGlyphs,
  type MapGlyphs,
  type Programs,
  type ThemeResources,
} from '../gpu-context';
import { windowCells } from '../grid';
import { late } from '../late-loader';
import { createMorphSnapshot, morphFragment, type MorphSnapshot, releaseMorph } from '../morph';
import { compilerMoved, linkLater, optionalProgram } from '../optional-programs';
import {
  type FrameLighting,
  type GlyphCover,
  glyphPass,
  type Grid,
  type View,
  type Weather,
} from '../passes';
import type { SceneTarget } from '../scene';
import { fullscreenVertex } from '../shaders/fullscreen';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { lampsDay } from './day';
import { lampShow } from './lights';
import { linkAhead, linkDrawings } from './modules';
import { resetQualitySamples } from './pace';
import { clearLifePointer } from './pointer';
import type { AtlasState } from './state';
import { syncMissedFixtures } from './street';
import { cssSize, sameCamera, view } from './view';

/** How close to a cell-size step, in zoom levels, its glyphs get built ahead of the crossing. */
const GLYPH_PREBUILD_ZOOM = 0.5;
/** How long the visitor leaves the map alone before it gets ready what other views need, ms. */
const AHEAD_REST_MS = 1000;
/**
 * And before the ground with its weather is asked for on a fair day. A driver that has never seen it
 * compiles for some 20 s, and a zoom in that time is slower: only while somebody just watches, then.
 */
const LATER_REST_MS = 20_000;

/** What a frame's glyph pass drew from, for the morph to draw it once more. */
export type GlyphPassInput = {
  view: View;
  grid: Grid;
  time: number;
  weather: Weather;
  lampShow: number;
  lifeTime: number;
  folklore: Parameters<typeof glyphPass>[17];
  carnival: Parameters<typeof glyphPass>[19];
  flare: Parameters<typeof glyphPass>[20];
  lighting: FrameLighting;
  /** What the surfaces leave of each class's own glyphs, when they drew (surfaces.ts). */
  cover?: GlyphCover;
};

/** What is on the GPU: programs, glyphs and render targets, and the last pictures drawn from them. */
export class PictureState {
  // GPU resources (gpu-context.ts). Glyphs depend on the device pixel ratio (atlas resolution)
  // and, for the map's, on the cell size step (density.ts), so each step's are kept once built.
  // The render targets are the map and label grids, each plus a one-cell margin on every side.
  programs: Programs | undefined;
  lastGlyphPass: GlyphPassInput | undefined;
  morph: MorphSnapshot | undefined;
  bloomTarget: BloomTarget | undefined;

  /** The map cell size step (density.ts `cellStep`), set by `resize`. */
  step: number | undefined;
  readonly mapGlyphs = new Map<number, MapGlyphs>();
  uniforms: ReturnType<typeof themeUniforms>;
  labelGlyphs: LabelGlyphs | undefined;
  themeRes: ThemeResources | undefined;
  targets: CellTargets | undefined;

  /** Bumped when the targets are recreated, so reads from the old ones are dropped. */
  targetsGeneration = 0;
  glyphPrebuild = false;

  /** The last picture of what stands still (`fresh`), and what whoever moves over it needs of it. */
  still:
    | {
        at: number;
        scene: SceneTarget;
        lighting: FrameLighting;
        crowned: boolean;
        lined: boolean;
        /** How much of what buildings and trees cast has come in (shadows.ts). */
        shadows: number;
      }
    | undefined;

  constructor(atlas: AtlasState) {
    this.programs = createPrograms(
      atlas.gl,
      atlas.options.fullUniforms,
      atlas.options.holdBootShaders,
    );
    this.uniforms = themeUniforms(atlas.theme);
  }
}

export const cellDev = (atlas: AtlasState) => atlas.picture.themeRes?.map.cellDev ?? { w: 1, h: 1 };

/** Forget every glyph atlas (a new theme or pixel ratio); `resize` builds what it needs. */
export const dropGlyphs = (atlas: AtlasState, deleteTextures: boolean) => {
  const { picture, gl } = atlas;
  if (deleteTextures) {
    for (const glyphs of picture.mapGlyphs.values()) deleteMapGlyphs(gl, glyphs);
    if (picture.labelGlyphs) deleteLabelGlyphs(gl, picture.labelGlyphs);
  }
  picture.mapGlyphs.clear();
  picture.labelGlyphs = undefined;
  picture.themeRes = undefined;
};

/** The glyphs for the current step, built the first time it is used. */
const useGlyphs = (atlas: AtlasState) => {
  const { picture, gl } = atlas;
  const at = picture.step ?? 0;
  let map = picture.mapGlyphs.get(at);
  if (!map) {
    map = createMapGlyphs(gl, atlas.theme, stepCell(atlas.schedule, at), atlas.dpr, atlas.font);
    picture.mapGlyphs.set(at, map);
  }
  picture.labelGlyphs ??= createLabelGlyphs(gl, atlas.labelCss, atlas.dpr, atlas.font);
  if (picture.themeRes?.map !== map || picture.themeRes.label !== picture.labelGlyphs) {
    picture.themeRes = { map, label: picture.labelGlyphs, uniforms: picture.uniforms };
    atlas.cellDirty = true;
    atlas.cellsFor = null;
  }
};

export const resize = (atlas: AtlasState) => {
  const { pointer, canvas, picture, gl, limits } = atlas;
  pointer.cursorCrownDirty ||= pointer.cursorCrownActive;
  pointer.cursorEffects.rebase();
  pointer.lifeHover.clear();
  resetQualitySamples(atlas);
  const nextDpr = Math.min(window.devicePixelRatio || 1, atlas.knobs.maxDpr);
  const width = Math.max(1, Math.round(canvas.clientWidth * nextDpr));
  const height = Math.max(1, Math.round(canvas.clientHeight * nextDpr));
  if (nextDpr !== atlas.dpr) {
    dropGlyphs(atlas, atlas.dpr !== 0);
    atlas.dpr = nextDpr;
  }
  picture.step = cellStep(atlas.schedule, atlas.camera.zoom, picture.step);
  useGlyphs(atlas);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  // The view, its one-cell neighborhood and the pan margin (grid.ts `windowCells`).
  const { cols, rows } = windowCells({ width, height }, cellDev(atlas));
  const { cols: labelCols, rows: labelRows } = windowCells({ width, height }, view(atlas).labelDev);
  if (
    !picture.targets ||
    picture.targets.cols !== cols ||
    picture.targets.rows !== rows ||
    picture.targets.labelCols !== labelCols ||
    picture.targets.labelRows !== labelRows
  ) {
    if (picture.targets) deleteCellTargets(gl, picture.targets);
    picture.lastGlyphPass = undefined;
    picture.targets = createCellTargets(gl, cols, rows, labelCols, labelRows);
    picture.targetsGeneration++;
    pointer.lifeHover.clear();
  }
  // Zooming out stops where the bounds fill the view (SPEC.md §3).
  const size = cssSize(atlas);
  limits.minZoom = Math.min(
    limits.maxZoom,
    Math.max(atlas.baseMinZoom, fitZoom(limits.bounds, size)),
  );
  const clamped = clampCamera(atlas.camera, limits, size);
  if (!sameCamera(clamped, atlas.camera)) {
    clearLifePointer(atlas);
    atlas.camera = clamped;
    atlas.emit('camerachange', { ...atlas.camera });
  }
  atlas.cellDirty = true;
  atlas.cellsFor = null;
  atlas.drawNow = true;
};

/** Near a step's edge, build the next step's glyphs while idle, not on the frame crossing it. */
export const prebuildGlyphs = (atlas: AtlasState) => {
  const { picture } = atlas;
  if (picture.glyphPrebuild || picture.step === undefined) return;
  for (const direction of [-1, 1]) {
    const next = cellStep(
      atlas.schedule,
      atlas.camera.zoom + direction * GLYPH_PREBUILD_ZOOM,
      picture.step,
    );
    if (next === picture.step || picture.mapGlyphs.has(next)) continue;
    picture.glyphPrebuild = true;
    const build = () => {
      picture.glyphPrebuild = false;
      if (atlas.destroyed || atlas.lost || picture.mapGlyphs.has(next)) return;
      picture.mapGlyphs.set(
        next,
        createMapGlyphs(
          atlas.gl,
          atlas.theme,
          stepCell(atlas.schedule, next),
          atlas.dpr,
          atlas.font,
        ),
      );
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(build);
    else setTimeout(build, 100);
    return;
  }
};

export const endBloom = (atlas: AtlasState) => {
  const { picture, gl } = atlas;
  if (picture.bloomTarget && !gl.isContextLost()) late()!.releaseBloom(gl, picture.bloomTarget);
  picture.bloomTarget = undefined;
};

/** The lights drawn into their halo's target, when there is a halo to draw this frame. */
export const bloomFrame = (
  atlas: AtlasState,
  v: View,
  frameTargets: NonNullable<typeof atlas.picture.targets>,
  rain: number,
  lighting: FrameLighting,
  time: number,
) => {
  const { picture, gl } = atlas;
  const bloom = late();
  const strength =
    bloom && atlas.knobs.bloom && atlas.theme === themes.dark
      ? bloom.bloomStrength(lampsDay(atlas), lampShow(atlas), rain, !!atlas.day.season?.fireworks)
      : 0;
  if (!bloom || strength <= 0 || !picture.programs) {
    endBloom(atlas);
    return undefined;
  }
  const linked = bloom.bloomPrograms(gl, picture.programs);
  if (!linked) return undefined;
  if (
    picture.bloomTarget?.cols !== frameTargets.cols ||
    picture.bloomTarget.rows !== frameTargets.rows
  ) {
    endBloom(atlas);
    picture.bloomTarget = bloom.createBloomTarget(gl, frameTargets.cols, frameTargets.rows);
  }
  const { lightTex } = frameTargets;
  bloom.bloomExtractPass(
    gl,
    picture.programs,
    linked,
    picture.bloomTarget,
    lightTex,
    lighting,
    time,
  );
  return { bloom, programs: linked, target: picture.bloomTarget, strength };
};

export const drawGlyphPass = (
  atlas: AtlasState,
  input: GlyphPassInput,
  snapshot?: WebGLFramebuffer,
) => {
  const { picture, day } = atlas;
  return glyphPass(
    atlas.gl,
    picture.programs!,
    picture.targets!,
    picture.themeRes!,
    atlas.theme,
    input.view,
    input.grid,
    input.cover,
    input.time,
    atlas.reducedMotion,
    day.daylight,
    input.weather,
    input.lampShow,
    day.moon,
    day.sun,
    atlas.focus,
    input.lifeTime,
    input.folklore,
    day.cropPass,
    input.carnival,
    input.flare,
    input.lighting,
    snapshot,
  );
};

export const endMorph = (atlas: AtlasState) => {
  const { picture, gl } = atlas;
  if (picture.morph && !gl.isContextLost()) releaseMorph(gl, picture.morph);
  picture.morph = undefined;
};

/** Before the map changes: keep the last frame to dissolve from (morph.ts). */
export const beginMorph = (atlas: AtlasState, now: number, duration?: number) => {
  const { picture, gl } = atlas;
  endMorph(atlas);
  const last = picture.lastGlyphPass;
  if (!last || !picture.programs || !picture.targets || !picture.themeRes) return;
  if (atlas.reducedMotion || !atlas.knobs.morph || !atlas.watch.watched()) return;
  if (!optionalProgram(gl, picture.programs, 'morph', fullscreenVertex, morphFragment)) return;
  picture.morph = createMorphSnapshot(
    gl,
    now,
    last.view.camera,
    last.view.frame?.width ?? last.view.width,
    last.view.frame?.height ?? last.view.height,
    duration,
  );
  drawGlyphPass(atlas, last, picture.morph.framebuffer);
};

/** From the boot shaders to the full ones, and what else has linked; `wait` where nothing can be drawn yet. */
export const stepShaders = (atlas: AtlasState, now: number): BootStage | undefined => {
  const { picture } = atlas;
  if (!picture.programs) return undefined;
  const moved = compilerMoved(picture.programs);
  if (!picture.programs.boot) linkDrawings(atlas);
  let bootStage: BootStage | undefined;
  if (picture.programs.boot) {
    bootStage = picture.programs.boot.poll(now, atlas.knobs.shadows);
    if (bootStage === 'wait') return bootStage;
    if (bootStage === 'full') {
      linkDrawings(atlas);
      beginMorph(atlas, now);
      picture.programs.boot?.commit();
      atlas.drawDirty = true;
      syncMissedFixtures(atlas);
      resetQualitySamples(atlas);
    }
  } else if (
    picture.programs.lite &&
    picture.programs.upgrade?.(
      (picture.programs.weak ? atlas.quality.choice === 'high' : atlas.knobs.shadows) &&
        now - atlas.lastInput >= 1000,
    )
  ) {
    // Shadows and water depth arrive with the cells' light. It waits for a moment without input,
    // for a tier that shows them, and on a weak machine to be asked for.
    beginMorph(atlas, now);
    atlas.drawDirty = true;
    resetQualitySamples(atlas);
  }
  const rested = atlas.travel.flight ? 0 : now - Math.max(atlas.lastInput, atlas.readyAt ?? now);
  // A pass went without its program: draw again once another has linked, as nothing else may.
  if (moved && picture.programs.waiting) {
    picture.programs.waiting = false;
    atlas.drawDirty = true;
  } else if (linkLater(picture.programs, rested >= LATER_REST_MS)) atlas.drawDirty = true;
  else if (rested >= AHEAD_REST_MS) linkAhead(atlas, rested >= LATER_REST_MS);
  return bootStage;
};
