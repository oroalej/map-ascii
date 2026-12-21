/**
 * The ink layer's CPU side (shaders/ink.ts): which classes carry which characters, where the
 * lattice of sites falls on screen, its atlas, and the draw. Loaded on its own after the first
 * frame, so it is outside the startup download.
 *
 * The lattice is fixed to the ground. At each whole zoom level its sites double, and the new ones
 * come in over the level, so a zoom never makes the characters jump or swim. Nothing is uploaded
 * per character: the vertex shader finds each site's surface in the cell pass's textures.
 */
import type { ProgramInfo } from './program-info';
import { classId, MAX_CLASSES, roofClasses } from './classes';
import { project } from './camera';
import { buildGlyphAtlas } from './glyphs/atlas';
import { CROP_STAGE, DEFAULT_SUN, type GlyphTables } from './glyphs/select';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';
import { cursorUniforms } from './life/cursor-wind';
import { INK_KEEP_SHIFT } from './life/config';
import type { Sun } from './life/sun';
import { optionalProgram } from './optional-programs';
import { lifeCellBits, sunVector, type CropPass, type FrameLighting, type Weather } from './passes';
import { INK_GLYPHS, inkFragment, inkVertex, Matter } from './shaders/ink';
import type { ThemeUniforms } from './theme-uniforms';

export const INK = {
  /** Sites this far apart (CSS px) when the finest ones have just started to come in. */
  pitch: [4, 5],
  /** The layer comes in over these zooms: below, a cell covers more than a character says. */
  zoom: [15, 16],
  /** Plants are smallest and largest at these zooms, and `grow` of full size at the first. */
  growZoom: [16, 20],
  grow: 0.5,
  /** Atlas slot, device px: twice the largest character, for the mipmaps to work down from. */
  slot: [20, 28],
  /** Sites on screen at most; a larger screen spaces them wider. */
  sites: 70_000,
  /** Their quads are made this many at a time. */
  quadStep: 20_000,
  /** Finest sites fainter than this aren't worth their vertices. */
  minFade: 0.02,
  /** The layer fades in over this long when it first draws, ms. */
  arriveMs: 500,
  /** How much of it thick mist and heavy rain hide. */
  mist: 0.75,
  rain: 0.3,
  /** Rows and columns past the screen's edges, for characters reaching back into view. */
  margin: 4,
} as const;

/** How much of its own glyphs a class keeps under the ink: the rest is the characters' to show. */
const KEEP: Partial<Record<keyof typeof Matter, number>> = {
  grass: 0.12,
  crown: 0.4,
  woods: 0.35,
  water: 0.3,
  roof: 0.38,
  crop: 0.25,
};

export type InkTables = { matter: Int32Array; keep: Float32Array };

/** What each class id carries, and what it keeps of its own glyphs. */
function inkTables(): InkTables {
  const matter = new Int32Array(MAX_CLASSES);
  const keep = new Float32Array(MAX_CLASSES).fill(1);
  const set = (names: readonly string[], kind: keyof typeof Matter) => {
    for (const name of names) {
      matter[classId(name)] = Matter[kind];
      keep[classId(name)] = KEEP[kind] ?? 1;
    }
  };
  set(['grass', 'park', 'planting', 'pitch'], 'grass');
  set(['tree_crown'], 'crown');
  set(['trees', 'shrubs'], 'woods');
  set(['water_river', 'water_stream', 'water_area', 'water_sea'], 'water');
  set(roofClasses, 'roof');
  set(['farmland'], 'crop');
  // Curbs and road paint, a pixel wide on the fine cells, step less harshly when they're softer.
  for (const name of ['road_major', 'road_mid', 'road_minor', 'path']) keep[classId(name)] = 0.6;
  // Class 0: ground nothing is mapped on.
  matter[0] = Matter.bare;
  return { matter, keep };
}
export const INK_TABLES = inkTables();

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (from: number, to: number, value: number) => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** `INK_TABLES.keep` packed over the glyph pass's cell bits (life/config.ts `INK_KEEP_SHIFT`). */
function keepBits(keep: ArrayLike<number>): Int32Array {
  return lifeCellBits.map(
    (bits, id) => bits | (Math.round((keep[id] ?? 1) * 127) << INK_KEEP_SHIFT),
  );
}
const withBlades = (stage: number) =>
  stage < 0 || stage === CROP_STAGE.growing || stage === CROP_STAGE.ripe;
const cropOut = keepBits(
  INK_TABLES.keep.map((keep, id) => (INK_TABLES.matter[id] === Matter.crop ? 1 : keep)),
);
const cropIn = keepBits(INK_TABLES.keep);
/** The glyph pass's cell bits for a crop stage: fields without blades keep all their own glyphs. */
export const inkCellBits = (stage: number): Int32Array => (withBlades(stage) ? cropIn : cropOut);

/** 0–1: how far the layer has faded in, this long after it first drew. */
export const inkArrival = (ms: number): number => smooth(0, INK.arriveMs, ms);

/** How strongly the layer draws at a camera zoom; 0 skips it. */
export const inkStrength = (zoom: number) => smooth(INK.zoom[0], INK.zoom[1], zoom);

export type InkLattice = {
  /** Lattice columns and rows covering the screen and its margin. */
  sites: [number, number];
  /** The lattice index of the first site, and where it falls on screen, device px. */
  site0: [number, number];
  first: [number, number];
  /** Between sites, device px. */
  pitch: [number, number];
  /** 0–1: how far in the finest sites are. */
  fade: number;
  /** Every site is fully in, so none are the finest. */
  whole: boolean;
};

/** Where the lattice falls for a view. `spread` widens it, for devices that draw fewer. */
export function inkLattice(
  view: Pick<View, 'camera' | 'dpr' | 'width' | 'height'>,
  minSpread = 1,
): InkLattice {
  const { camera, dpr, width, height } = view;
  // By the screen alone: a spread that moved with the zoom would drag the sites over the ground.
  const area = (width * height) / (dpr * dpr) / (INK.pitch[0] * INK.pitch[1]);
  const spread = Math.max(minSpread, Math.sqrt(area / INK.sites));
  // Widening shifts which zoom each lattice level belongs to, keeping its sites on the ground.
  const zoom = camera.zoom - Math.log2(spread);
  const part = zoom - Math.floor(zoom);
  const fade = smooth(0, 1, part);
  const whole = fade <= INK.minFade;
  const scale = spread * 2 ** (whole ? part + 1 : part) * dpr;
  const pitch = INK.pitch.map((p) => p * scale) as [number, number];
  const [x, y] = project(camera.lng, camera.lat, camera.zoom);
  const corner = [Math.round(x * dpr - width / 2), Math.round(y * dpr - height / 2)] as const;
  const site0 = corner.map((c, i) => Math.floor(c / pitch[i]!) - INK.margin) as [number, number];
  return {
    sites: [
      Math.ceil(width / pitch[0]) + 2 * INK.margin,
      Math.ceil(height / pitch[1]) + 2 * INK.margin,
    ],
    site0,
    first: [site0[0] * pitch[0] - corner[0], site0[1] * pitch[1] - corner[1]],
    pitch,
    fade: whole ? 1 : fade,
    whole,
  };
}

/** The blade: a stroke that narrows to its tip, softer at the edges than any font's bar. */
function drawBlade(data: Uint8Array, stride: number, x0: number, w: number, h: number) {
  for (let y = 0; y < h; y++) {
    const up = 1 - (y + 0.5) / h;
    const half = (w / 2) * 0.62 * (1 - 0.8 * up ** 1.6);
    for (let x = 0; x < w; x++) {
      const away = Math.abs(x + 0.5 - w / 2);
      data[y * stride + x0 + x] = Math.round(255 * clamp01((half - away) / 2.5 + 0.5));
    }
  }
}

/** The layer's characters, built on its first draw; `deletePrograms` lets them go. */
function inkAtlas(gl: GL, programs: Programs, font: string): WebGLTexture {
  if (programs.inkAtlas) return programs.inkAtlas;
  const [w, h] = INK.slot;
  const atlas = buildGlyphAtlas(INK_GLYPHS, w, h, font);
  drawBlade(atlas.data, atlas.width, w, w, h);
  const texture = createTexture(gl, gl.R8, gl.RED, atlas.width, atlas.height, atlas.data);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return (programs.inkAtlas = texture);
}

/**
 * Quads by index, so a site's four corners run the vertex shader once each. Grown to the most
 * sites asked for; there is no vertex data, as gl_VertexID alone says which site and corner.
 */
function bindInkQuads(gl: GL, programs: Programs, sites: number): void {
  const fresh = !programs.inkQuads;
  const quads = (programs.inkQuads ??= {
    vao: gl.createVertexArray(),
    indices: gl.createBuffer(),
    sites: 0,
  });
  gl.bindVertexArray(quads.vao);
  if (fresh) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quads.indices);
  if (quads.sites >= sites) return;
  // In steps, so a zoom doesn't rebuild them frame after frame.
  quads.sites = Math.ceil(sites / INK.quadStep) * INK.quadStep;
  const indices = new Uint32Array(quads.sites * 6);
  for (let site = 0, i = 0, v = 0; site < quads.sites; site++, i += 6, v += 4) {
    indices[i] = v;
    indices[i + 1] = indices[i + 4] = v + 1;
    indices[i + 2] = indices[i + 3] = v + 2;
    indices[i + 5] = v + 3;
  }
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
}

/** The layer's program, once it has linked; the first ask submits it. */
export const inkProgram = (gl: GL, programs: Programs): ProgramInfo | undefined =>
  optionalProgram(gl, programs, 'ink', inkVertex, inkFragment);

export type InkFrame = {
  view: View;
  grid: Grid;
  labelGrid: Grid;
  time: number;
  daylight: number;
  moon: number;
  sun: Sun | null;
  weather: Weather;
  lighting: FrameLighting;
  crop: CropPass | null;
  onDark: boolean;
  spread: number;
  /** 0–1: `inkStrength`, as far as the layer has arrived. */
  strength: number;
  font: string;
};

/** Draw the layer over the glyph pass's frame. Leaves blending off, as the passes expect. */
export function inkPass(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  colors: ThemeUniforms,
  tables: Pick<GlyphTables, 'colors'>,
  frame: InkFrame,
): void {
  const { view, grid, labelGrid, weather, sun } = frame;
  if (frame.strength <= 0) return;
  const lattice = inkLattice(view, frame.spread);
  const stage = frame.crop?.stage ?? -1;
  const sunward = sun && sun.altitude > 0 ? sunVector(sun) : null;
  const flat = sunward ? Math.hypot(sunward[0], sunward[1]) || 1 : 1;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...frame.lighting,
      u_sites: lattice.sites,
      u_site0: lattice.site0,
      u_first: lattice.first,
      u_pitch: lattice.pitch,
      u_fade: lattice.fade,
      u_whole: lattice.whole,
      u_grow:
        INK.grow + (1 - INK.grow) * smooth(INK.growZoom[0], INK.growZoom[1], view.camera.zoom),
      u_size: [view.width, view.height],
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_dpr: view.dpr,
      u_time: frame.time,
      u_moon: frame.moon,
      u_wind: weather.wind?.strength ?? 0,
      u_windDir: weather.wind?.dir ?? [1, 0],
      ...cursorUniforms(weather.cursorWind),
      u_colors: tables.colors,
      u_matter: INK_TABLES.matter,
      u_accent: colors.accent,
      u_cropTint: frame.crop?.tint ?? [1, 1, 1],
      u_cropBlades: withBlades(stage),
      u_glint: colors.waterGlint,
      u_foam: colors.waterFoam,
      u_noonLift: colors.noonLift,
      u_ground: colors.ground,
      u_onDark: frame.onDark,
      u_crownSun: sunward ?? [-Math.SQRT1_2, -Math.SQRT1_2, 0.7],
      u_sunDir: sunward ? [sunward[0] / flat, sunward[1] / flat] : DEFAULT_SUN,
      u_sunGlint: weather.sunGlint ?? 0,
      u_strength: frame.strength * (1 - INK.rain * Math.min(1, weather.rain)),
      u_veil: Math.min(1, weather.mist ?? 0) * INK.mist,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_subId: targets.sub.idTex,
      u_roofs: colors.roofs,
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_atlas: inkAtlas(gl, programs, frame.font),
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  const sites = lattice.sites[0] * lattice.sites[1];
  bindInkQuads(gl, programs, sites);
  gl.drawElements(gl.TRIANGLES, 6 * sites, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
