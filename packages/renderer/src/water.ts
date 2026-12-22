/**
 * The water's CPU side (shaders/water.ts): its half-size texture, the boats whose wakes are drawn
 * into it, and the passes. Part of the ink layer's module (ink.ts), so it is outside the startup
 * download and draws where that layer does.
 */
import { project } from './camera';
import { classId } from './classes';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { GlyphTables } from './glyphs/select';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';
import { WAKE } from './life/config';
import type { VisibleAgent } from './life/simulate';
import { VEHICLES } from './life/vehicles';
import { optionalProgram } from './optional-programs';
import type { FrameLighting, Weather } from './passes';
import type { ProgramInfo } from './program-info';
import { fullscreenVertex } from './shaders/fullscreen';
import {
  wakeFragment,
  WAKES,
  wakeVertex,
  WATER_SQUARE,
  waterFieldFragment,
  waterFragment,
  waterVertex,
} from './shaders/water';
import type { ThemeUniforms } from './theme-uniforms';

export const WATER = {
  /** The texture's texels are this many canvas px across. */
  scale: 2,
  /** How far from the bank the water shoals, and how wide its lapping edge is, m. */
  shoal: 5,
  lap: 0.5,
  /** The least a letter needs, in its own widths; the rows' spacing to the letters'. */
  letter: 0.85,
  row: 1,
  /** Letters halfway between come in once the others are this many times the least apart. */
  finer: 1.5,
  /** Swells come in as a metre grows from the first to the second, CSS px. */
  swells: [0.5, 1.6],
  /** The moon and the sun in the water: where on screen (a share of it), and the size, CSS px. */
  disc: [0.57, 0.42, 70],
  /** The moon is at least this many letters across from its middle. */
  discLetters: 4.6,
  sunDisc: [0.4, 0.34, 210],
} as const;

/** The water classes, in the order the shader compares them. */
export const WATER_CLASSES = ['water_river', 'water_stream', 'water_area', 'water_sea'].map(
  classId,
);
/** Deep water's wavelength, m per (m/s)²: 2π/g. */
const WAVELENGTH = (Math.PI * 2) / 9.81;

type WaterField = NonNullable<Programs['waterField']>;

/** The water's texture for a canvas size, made again when that changes. */
function waterField(gl: GL, programs: Programs, width: number, height: number): WaterField {
  const w = Math.ceil(width / WATER.scale),
    h = Math.ceil(height / WATER.scale);
  const held = programs.waterField;
  if (held?.width === w && held.height === h) return held;
  if (held) {
    gl.deleteTexture(held.texture);
    gl.deleteFramebuffer(held.framebuffer);
  }
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return (programs.waterField = { width: w, height: h, texture, framebuffer });
}

const linkedAll = (programs: Programs, names: readonly string[]) =>
  names.every((name) => programs.optional?.get(name)?.info);
/** Whether the water draws itself, so its cells need no glyphs of their own. */
export const waterDrawn = (programs: Programs): boolean =>
  linkedAll(programs, ['water field', 'water']);
/** Whether the wakes are drawn here, so the cells need not draw theirs (life/wakes.ts). */
export const wakesDrawn = (programs: Programs): boolean =>
  waterDrawn(programs) && linkedAll(programs, ['wake']);

export type WaterPrograms = { field: ProgramInfo; wake?: ProgramInfo; surface: ProgramInfo };

/** The surface's programs, once they have linked; the wakes' may come after the rest. */
export function waterPrograms(gl: GL, programs: Programs): WaterPrograms | undefined {
  const field = optionalProgram(gl, programs, 'water field', fullscreenVertex, waterFieldFragment);
  const surface = optionalProgram(gl, programs, 'water', waterVertex, waterFragment);
  const wake = optionalProgram(gl, programs, 'wake', wakeVertex, wakeFragment);
  return field && surface && { field, wake, surface };
}

export type WakeSet = {
  boats: Float32Array;
  hulls: Float32Array;
  waves: Float32Array;
  count: number;
};
const wakes: WakeSet = {
  boats: new Float32Array(WAKES * 4),
  hulls: new Float32Array(WAKES * 4),
  waves: new Float32Array(WAKES * 4),
  count: 0,
};

/**
 * The wakes on screen, for the shader's uniforms: where each boat's bow is, one metre along its
 * heading in device px, and how long, wide, strong and finely waved its wake is.
 */
export function packWakes(
  agents: readonly VisibleAgent[],
  toCell: (lng: number, lat: number) => [number, number],
  view: Pick<View, 'width' | 'height' | 'cellDev'>,
  grid: Pick<Grid, 'shiftX' | 'shiftY'>,
  world: { origin: readonly number[]; step: readonly number[] },
): WakeSet {
  wakes.count = 0;
  const { w, h } = view.cellDev;
  for (const agent of agents) {
    const { wake, ahead, vehicle } = agent;
    if (!wake || !ahead || !vehicle) continue;
    const longest = WAKE.length[vehicle as keyof typeof WAKE.length];
    if (!longest) continue;
    const at = toCell(agent.lng, agent.lat),
      to = toCell(ahead[0], ahead[1]);
    const { length, width } = VEHICLES[vehicle];
    const ax = (to[0] - at[0]) * w,
      ay = (to[1] - at[1]) * h;
    const x = at[0] * w - grid.shiftX + (ax * length) / 2,
      y = at[1] * h - grid.shiftY + (ay * length) / 2;
    const reach = longest * (WAKE.baseLength + (1 - WAKE.baseLength) * wake);
    const far = (length + reach) * Math.hypot(ax, ay) * 1.1;
    if (x < -far || y < -far || x > view.width + far || y > view.height + far) continue;
    const i = wakes.count * 4;
    wakes.boats.set([x, y, ax, ay], i);
    wakes.hulls.set([length, width, reach, 0.6 + 0.4 * wake], i);
    // A slow hull's waves are too short to see; these are about its own length at most.
    const speed = wake * WAKE.fullSpeed;
    const waves = Math.min(length * 0.9, Math.max(1.5, WAVELENGTH * speed * speed));
    wakes.waves.set(
      [
        world.origin[0]! + ((x + grid.shiftX) / w) * world.step[0]!,
        world.origin[1]! + ((y + grid.shiftY) / h) * world.step[1]!,
        waves,
        0,
      ],
      i,
    );
    if (++wakes.count === WAKES) break;
  }
  return wakes;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export type WaterSky = {
  u_disc: [number, number, number];
  u_sky: [number, number];
};

/** The moon's disc and its glare, or by day the sun's glare alone. */
export function waterSky(
  view: Pick<View, 'width' | 'height' | 'dpr'>,
  daylight: number,
  moon: number,
  sunGlint: number,
  char: number,
): WaterSky {
  const dark = clamp01((1 - daylight - 0.45) / 0.45);
  const lit = moon * dark;
  const [x, y, size] = lit > 0 ? WATER.disc : WATER.sunDisc;
  return {
    u_disc: [x * view.width, y * view.height, Math.max(size * view.dpr, char * WATER.discLetters)],
    u_sky: [lit, lit > 0 ? lit * 0.5 : clamp01(sunGlint)],
  };
}

export type WaterFrame = {
  view: View;
  grid: Grid;
  labelGrid: Grid;
  time: number;
  moon: number;
  weather: Weather;
  lighting: FrameLighting;
  /** 0–1: how far the ink layer has come in, and the water with it. */
  strength: number;
  /** A letter's box, device px (ink.ts `inkLattice`). */
  char: readonly [number, number];
  sky: WaterSky;
  atlas: WebGLTexture;
  agents: readonly VisibleAgent[];
  toCell: ((lng: number, lat: number) => [number, number]) | undefined;
};

const mix = (a: readonly number[], b: readonly number[], t: number) =>
  a.map((v, i) => v + (b[i]! - v) * t);

export type WaterRows = {
  /** Between letters and between rows, device px. */
  gap: [number, number];
  /** Which letter on the ground the screen's corner falls in, and how far into it, device px. */
  base: [number, number];
  offset: [number, number];
  /** 0–1: how far in the letters halfway between these are. */
  fine: number;
};

/**
 * The rows the water's letters stand in: fixed to the ground, never closer than a letter needs, and
 * doubled as they part. The rows between come in over the last of it, so nothing jumps.
 */
export function waterRows(
  view: Pick<View, 'camera' | 'dpr' | 'width' | 'height'>,
  char: readonly [number, number],
): WaterRows {
  const { camera, dpr, width, height } = view;
  const least = (char[0] * WATER.letter) / dpr;
  // In CSS px, a power of two of the map's own.
  const wide = 2 ** (camera.zoom - Math.floor(camera.zoom - Math.log2(least)));
  const gap: [number, number] = [wide * dpr, wide * dpr * WATER.row];
  const [x, y] = project(camera.lng, camera.lat, camera.zoom);
  const corner = [x * dpr - width / 2, y * dpr - height / 2];
  const base = corner.map((c, i) => Math.floor(c / gap[i]!)) as [number, number];
  const part = clamp01((wide / least - WATER.finer) / (1.95 - WATER.finer));
  return {
    gap,
    base,
    offset: corner.map((c, i) => c - base[i]! * gap[i]!) as [number, number],
    fine: part * part * (3 - 2 * part),
  };
}

/**
 * Find the water, draw the wakes into it, and paint the surface over the cells. Leaves blending
 * off, as the passes expect.
 */
export function waterPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  colors: ThemeUniforms,
  tables: Pick<GlyphTables, 'colors'>,
  frame: WaterFrame,
): void {
  const linked = waterPrograms(gl, programs);
  if (!linked) return;
  const { view, grid, labelGrid, weather, lighting } = frame;
  const field = waterField(gl, programs, view.width, view.height);
  const shift = [grid.shiftX, grid.shiftY],
    cell = [view.cellDev.w, view.cellDev.h];
  gl.bindFramebuffer(gl.FRAMEBUFFER, field.framebuffer);
  gl.viewport(0, 0, field.width, field.height);
  gl.bindVertexArray(programs.emptyVao);
  gl.useProgram(linked.field.program);
  setChangedUniforms(
    linked.field,
    {
      u_subClass: targets.sub.classTex,
      u_height: view.height,
      u_scale: WATER.scale,
      u_shift: shift,
      u_cell: cell,
      u_waters: WATER_CLASSES,
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_time: frame.time,
    },
    programs.fullUniforms,
  );
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  const step = lighting.u_meterStep;
  const metresPerPx = step[0] / view.cellDev.w;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (linked.wake && frame.toCell && metresPerPx > 0) {
    const set = packWakes(frame.agents, frame.toCell, view, grid, {
      origin: lighting.u_meterOrigin,
      step,
    });
    if (set.count) {
      gl.useProgram(linked.wake.program);
      setChangedUniforms(
        linked.wake,
        {
          u_size: [view.width, view.height],
          u_boats: set.boats,
          u_hulls: set.hulls,
          u_waves: set.waves,
          u_texel: metresPerPx * WATER.scale,
        },
        programs.fullUniforms,
      );
      gl.colorMask(true, true, false, false);
      gl.drawArrays(gl.TRIANGLES, 0, 6 * set.count);
      gl.colorMask(true, true, true, true);
    }
  }
  gl.bindTexture(gl.TEXTURE_2D, field.texture);
  gl.generateMipmap(gl.TEXTURE_2D);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
  gl.useProgram(linked.surface.program);
  const color = (id: number) => Array.from(tables.colors.slice(id * 3, id * 3 + 3));
  // Deep water with a little of the class's own color, which the map's glyphs wear bright.
  const body = mix(colors.waterDeep, color(WATER_CLASSES[0]!), 0.1);
  const rows = waterRows(view, frame.char);
  const level = (metres: number) =>
    metresPerPx > 0 ? Math.max(0, Math.log2(metres / metresPerPx / WATER.scale)) : 0;
  // CSS px to a metre: far out, the swells are finer than the screen.
  const px = metresPerPx > 0 ? 1 / metresPerPx / view.dpr : 0;
  const squares = [view.width, view.height].map((px) => Math.ceil(px / WATER_SQUARE));
  setChangedUniforms(
    linked.surface,
    {
      u_across: squares[0],
      u_field: field.texture,
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_light: targets.lightTex,
      u_lamps: lighting.u_lampShow * clamp01((1 - lighting.u_daylight - 0.25) / 0.55),
      u_size: [view.width, view.height],
      u_shift: shift,
      u_cell: cell,
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_char: frame.char,
      u_atlas: frame.atlas,
      u_rows: [...rows.gap, ...rows.offset],
      u_rowBase: rows.base,
      u_rowMeters: [rows.gap[0] * metresPerPx || 1, rows.fine],
      u_time: frame.time,
      u_daylight: lighting.u_daylight,
      u_moon: frame.moon,
      u_noonLift: colors.noonLift,
      u_body: body,
      u_shallow: mix(body, colors.waterBank, 0.45),
      u_deep: colors.waterDeep,
      // Pale water, on paper, darkens less than the dark map's.
      u_trough: colors.waterDeep.map((c) => c * (0.45 + 0.6 * colors.waterDeep[1])),
      u_foam: colors.waterFoam,
      u_glint: colors.waterGlint,
      ...frame.sky,
      u_reach: [Math.min(5, level(WATER.lap)), Math.min(6, level(WATER.shoal))],
      u_detail: clamp01((px - WATER.swells[0]) / (WATER.swells[1] - WATER.swells[0])),
      // Mist lies over it, and in rain the cells' streaks and splashes show through.
      u_strength:
        frame.strength *
        (1 - 0.6 * Math.min(1, weather.mist ?? 0)) *
        (1 - 0.3 * Math.min(1, weather.rain)),
    },
    programs.fullUniforms,
  );
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, squares[0]! * squares[1]!);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
