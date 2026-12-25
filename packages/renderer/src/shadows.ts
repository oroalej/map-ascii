/**
 * The shadow layer's CPU side (shaders/shadows.ts): draws what the tiles' walls and trees cast into a
 * screen-size target when the view or the sun has moved, and lays it over each frame. Loaded with
 * the road layer; until its programs link, and without it, the cells draw the shadows (`cellShade`).
 */
import { clamp } from './math';
import { bindFrame } from './scene';
import { characterWidth } from './characters';
import { classId, MAX_CLASSES } from './classes';
import { context2d } from './glyphs/atlas';
import {
  createTexture,
  setChangedUniforms,
  type CellTargets,
  type GL,
  type RecordBuffer,
} from './gpu';
import type { Programs } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { closedSky } from './life/sky';
import type { Sun } from './life/sun';
import { optionalProgram } from './optional-programs';
import { gustUniforms } from './life/gusts';
import type { FrameLighting, Weather } from './passes';
import type { ProgramInfo } from './program-info';
import { COVERS, ROAD_IDS, roadPlace, UNDER_TREES, type RoadLayers } from './roads';
import { fullscreenVertex } from './shaders/fullscreen';
import { castFragment, castVertex, LEAF, shadowFragment } from './shaders/shadows';
import { speciesUniforms, type CityTrees } from './species';
import { FALL, shadowFall } from './sunlight';
import { swingUniforms } from './touch/swing';
import type { LiveTouch } from './touch/touches';
import { woodsLattice } from './trees';

export const SHADOWS = {
  /** The layer takes over from the cells between these zooms. */
  zoom: [15.4, 16.2],
  /** The longest shadow, m. */
  reach: 40,
  /** What is left of the light in full shade: cool, by what the sky still gives. */
  tint: { dark: [0.31, 0.37, 0.55], light: [0.52, 0.57, 0.72] },
  /** The same on open ground, which gives back more of it than streets and roofs do. */
  open: { dark: [0.39, 0.47, 0.69], light: [0.5, 0.55, 0.71] },
  /** The sun on open ground, over the frame's own light. */
  sunlit: { dark: [1.13, 1.1, 1.04], light: [1.04, 1.03, 1] },
  /** Trees at least this wide from their trunk, CSS px (trees.ts `LEAST`). */
  least: 2.5,
} as const;

const ramp = ([from, to]: readonly [number, number], t: number) => clamp((t - from) / (to - from));

/** 0–1: how much of the shadows this layer draws at a camera zoom. */
export const shadowStrength = (zoom: number): number => ramp(SHADOWS.zoom, zoom);

export type ShadowTarget = {
  width: number;
  height: number;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** The crowns' shapes, for as long as the context lives. */
  leaves: WebGLTexture;
  /** What it was last drawn for. */
  drawn?: { layers: RoadLayers; key: string };
};

export function releaseShadows(gl: GL, target: Omit<ShadowTarget, 'leaves'>): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

type Pen = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'globalAlpha'
  | 'globalCompositeOperation'
  | 'lineWidth'
  | 'setTransform'
  | 'beginPath'
  | 'arc'
  | 'ellipse'
  | 'moveTo'
  | 'lineTo'
  | 'fill'
  | 'stroke'
>;

/** The shapes crowns are cut from: leafy ones with the sun coming through them, palms, a conifer. */
export function drawLeaves(
  ctx: Pen,
  { size, columns, rows, leafy, palms, reach }: typeof LEAF,
): void {
  let seed = 7;
  const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  };
  const unit = (size / 2) * reach;
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineWidth = 0.022;
  for (let slot = 0; slot < columns * rows; slot++) {
    const [x0, y0] = [(slot % columns) + 0.5, Math.floor(slot / columns) + 0.5];
    ctx.setTransform(unit, 0, 0, unit, x0 * size, y0 * size);
    if (slot < leafy) {
      // Boughs of single leaves, thinner toward their edge, so the sun comes through by itself.
      const boughs = 8 + (slot % 3);
      dot(0, 0, 0.3);
      for (let i = 0; i < boughs; i++) {
        const turn = ((i + dice() * 0.6) / boughs) * 2 * Math.PI,
          r = 0.27 + 0.13 * dice(),
          far = 0.93 - r - 0.16 * dice() ** 2,
          [x, y] = [Math.cos(turn) * far, Math.sin(turn) * far];
        dot(x, y, r * 0.45);
        for (let k = 0; k < 85; k++) {
          const [a, out] = [dice() * 7, r * (0.3 + 0.75 * Math.sqrt(dice()))];
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(a) * out, y + Math.sin(a) * out, 0.062, 0.026, dice() * 7, 0, 7);
          ctx.fill();
        }
      }
      // And in a few gaps, in round images of it.
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 26; i++) {
        const [turn, far] = [dice() * 7, 0.1 + 0.65 * Math.sqrt(dice())];
        ctx.globalAlpha = 0.5 + 0.5 * dice();
        dot(Math.cos(turn) * far, Math.sin(turn) * far, 0.02 + 0.045 * dice() ** 2);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else {
      const palm = slot < leafy + palms,
        fronds = palm ? 10 + (slot % 2) : 26;
      dot(0, 0, palm ? 0.09 : 0.4);
      for (let i = 0; i < fronds; i++) {
        const turn = ((i + 0.6 * dice()) / fronds) * 2 * Math.PI,
          long = palm ? 0.8 + 0.18 * dice() : 0.55 + 0.42 * (i % 2),
          bend = palm ? (dice() - 0.5) * 0.5 : 0;
        // Leaflets off a bent rib, longest at its middle.
        for (let k = 1; k <= 22; k++) {
          const t = k / 22,
            a = turn + bend * t * t,
            [x, y] = [Math.cos(a) * long * t, Math.sin(a) * long * t],
            leaf = (palm ? 0.2 : 0.13) * Math.sin(Math.PI * t ** 0.7) + 0.02;
          ctx.beginPath();
          for (const side of [-0.9, 0.9]) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(a + side) * leaf, y + Math.sin(a + side) * leaf);
          }
          ctx.stroke();
          dot(x, y, 0.016);
        }
      }
    }
  }
}

function leafStamps(gl: GL): WebGLTexture {
  const [width, height] = [LEAF.size * LEAF.columns, LEAF.size * LEAF.rows];
  const ctx = context2d(width, height);
  drawLeaves(ctx, LEAF);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const shapes = Uint8Array.from({ length: width * height }, (_, i) => pixels[i * 4 + 3]!);
  const texture = createTexture(gl, gl.R8, gl.RED, width, height, shapes);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
}

function shadowTarget(
  gl: GL,
  programs: Programs,
  { width, height }: Pick<View, 'width' | 'height'>,
): ShadowTarget {
  const old = programs.shadows;
  if (old?.width === width && old.height === height) return old;
  if (old) releaseShadows(gl, old);
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const leaves = old?.leaves ?? leafStamps(gl);
  return (programs.shadows = { width, height, texture, framebuffer, leaves });
}

export type ShadowPrograms = { casts: ProgramInfo; composite: ProgramInfo };

const castProgram = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'shadow-casts', castVertex, castFragment);

/** Both programs, once they have linked; the first asks submit them one after the other. */
export function shadowPrograms(gl: GL, programs: Programs): ShadowPrograms | undefined {
  const casts = castProgram(gl, programs);
  if (!casts) return undefined;
  const composite = optionalProgram(gl, programs, 'shadows', fullscreenVertex, shadowFragment);
  return composite && { casts, composite };
}

const WOODED = ['trees', 'shrubs'] as const;

export type ShadowFrame = {
  view: View;
  grid: Grid;
  placement: GridPlacement;
  layers: RoadLayers;
  /** Which trees the city has (species.ts). */
  species: CityTrees;
  sun: Sun | null;
  /** What casts at night (life/moon.ts): only the characters show it (drawings/clouds.ts). */
  moon?: Sun | undefined;
  time: number;
  weather: Weather;
  lighting: FrameLighting;
  /** What answers the visitor's clicks: the shadow of a tree that is shaken swings. */
  touches?: readonly LiveTouch[] | undefined;
  onDark: boolean;
  /** Whether trees draw themselves over it (trees.ts), rather than the cells. */
  trees: boolean;
  /** 0–1: how far the layer has come in. */
  strength: number;
};

type CastFrame = Pick<
  ShadowFrame,
  'view' | 'grid' | 'placement' | 'layers' | 'species' | 'sun' | 'moon' | 'weather' | 'lighting'
>;

/** Draw what everything casts into the target, unless it already holds this view under this sun. */
export function castPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  frame: CastFrame,
  walls = true,
): ShadowTarget {
  const { view, layers } = frame;
  // The characters read trees' only a few times each: half the size is a quarter of the work.
  const [width, height] = [view.width, view.height].map((px) => (walls ? px : Math.ceil(px / 2))) as [number, number]; // prettier-ignore
  const target = shadowTarget(gl, programs, { width, height });
  const { lng, lat, zoom } = view.camera;
  const fall = shadowFall(frame.sun ?? frame.moon);
  const kinds = speciesUniforms(frame.species, frame.weather.year);
  const key = [lng, lat, zoom, ...fall, ...kinds.u_species].join();
  if (target.drawn?.layers === layers && target.drawn.key === key) return target;
  target.drawn = { layers, key };
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, width, height);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  drawCasts(gl, programs, program, targets, frame, fall, { walls, leaves: target.leaves });
  return target;
}

/**
 * Draws all that casts as far as it falls into what is bound, blended by MAX: shadows, and where the
 * rain does not reach (drawings/shelter.ts), whose program reads no `leaves`.
 */
export function drawCasts(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  { view, grid, placement, layers, species, weather, lighting }: Omit<CastFrame, 'sun' | 'moon'>,
  fall: readonly [number, number, number],
  {
    walls = true,
    woods: wooded = true,
    leaves,
  }: { walls?: boolean; woods?: boolean; leaves?: WebGLTexture } = {},
): void {
  const { u_meterOrigin: origin, u_meterStep: step } = lighting;
  const perMeter = view.cellDev.w / step[0];
  gl.useProgram(program.program);
  const woods = woodsLattice(origin, step, [targets.cols, targets.rows], perMeter, view.dpr);
  setChangedUniforms(
    program,
    {
      u_size: [view.width, view.height],
      u_perMeter: perMeter,
      u_fall: fall,
      u_reach: SHADOWS.reach,
      u_least: (SHADOWS.least * view.dpr) / perMeter,
      u_back: (view.cellDev.h * 0.7) / perMeter,
      ...speciesUniforms(species, weather.year),
      u_lattice: [...woods.first, woods.size[0]],
      u_apart: woods.apart,
      u_come: woods.come,
      u_wooded: Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
        Number(WOODED.some((name) => classId(name) === id)),
      ),
      u_baseClass: targets.subBase.classTex,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_meterOrigin: origin,
      u_meterStep: step,
      ...(leaves && { u_leaves: leaves }),
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  const draw = (u_cast: number, kind: 'walls' | 'trees') => {
    for (const { tile, mesh } of layers.tiles) {
      const records: RecordBuffer | undefined = mesh[kind];
      if (!records) continue;
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(program, { u_cast, u_place }, programs.fullUniforms);
      gl.bindVertexArray(records.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records.count);
    }
  };
  if (walls) draw(0, 'walls');
  // Trees cast nothing without a sun; walls still darken the ground at their foot.
  if (fall[2] > 0) {
    draw(1, 'trees');
    if (wooded && [...layers.region, ...layers.tiles].some(({ mesh }) => mesh.woods)) {
      setChangedUniforms(program, { u_cast: 2 }, programs.fullUniforms);
      gl.bindVertexArray(programs.emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, woods.size[0] * woods.size[1]);
    }
  }
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

/**
 * Only what trees cast, for the characters of the ground (drawings/clouds.ts) where the frame itself
 * goes without shadows. Returns whether it is there.
 */
export function treeShadows(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: ShadowFrame,
): boolean {
  const casts = castProgram(gl, programs);
  if (!casts) return false;
  castPass(gl, programs, casts, targets, frame, false);
  bindFrame(gl, frame.view);
  return true;
}

/** Shade the frame. Leaves blending off, as the passes expect. */
export function shadowPass(
  gl: GL,
  programs: Programs,
  { casts, composite }: ShadowPrograms,
  targets: CellTargets,
  frame: ShadowFrame,
): void {
  if (frame.strength <= 0) return;
  const { view, grid, lighting, weather, sun } = frame;
  const target = castPass(gl, programs, casts, targets, frame);
  // Without the crowns where trees draw themselves: what is under them is shaded too.
  const { classTex, attrTex } = frame.trees ? targets.subBase : targets.sub;
  const tone = frame.onDark ? 'dark' : 'light';
  const wide = characterWidth(view.camera.zoom) * view.dpr;
  const perMeter = view.cellDev.w / lighting.u_meterStep[0];
  const fall = shadowFall(sun ?? frame.moon);
  bindFrame(gl, view);
  gl.useProgram(composite.program);
  setChangedUniforms(
    composite,
    {
      ...lighting,
      u_casts: target.texture,
      u_subClass: classTex,
      u_subAttr: attrTex,
      u_glyphs: targets.glyphTex,
      u_covers: frame.trees ? UNDER_TREES : COVERS,
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_perMeter: perMeter,
      u_sunlit: SHADOWS.sunlit[tone],
      u_road: ROAD_IDS,
      u_gloom: Math.min(1, weather.gloom ?? weather.rain),
      u_sunny: ramp(FALL.low, sun?.altitude ?? 0) * (1 - closedSky(weather.cloudCover ?? 0)),
      u_tint: SHADOWS.tint[tone],
      u_open: SHADOWS.open[tone],
      u_time: frame.time,
      ...gustUniforms(weather, view.cellDev, grid, [wide, wide]),
      ...swingUniforms(frame.touches, frame, fall, perMeter, wide),
      u_sunFall: fall,
      u_strength: frame.strength,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  // The frame times twice the shade, so that it can lift a little too; the canvas keeps its alpha.
  gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
