/**
 * The ink layer's CPU side (shaders/ink.ts): which classes carry which characters, where the
 * lattice of sites falls on screen, its atlas, and the draw. Loaded on its own after the first
 * frame, so it is outside the startup download.
 *
 * Characters grow with the zoom, slower than the ground does, on a lattice fixed to the ground. As
 * the ground opens between them, new columns and new rows come in, each axis in its turn, so a zoom
 * never makes them jump, swim or thin out. Nothing is uploaded per character: the vertex shader
 * finds each site's surface in the cell pass's textures.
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
import type { VisibleAgent } from './life/simulate';
import type { Sun } from './life/sun';
import { optionalProgram } from './optional-programs';
import { lifeCellBits, sunVector, type CropPass, type FrameLighting, type Weather } from './passes';
import { roofPass } from './roof-letters';
import { INK_GLYPHS, INK_SLOT, inkFragment, inkVertex, Matter } from './shaders/ink';
import type { ThemeUniforms } from './theme-uniforms';
import { waterPass, waterSky, type WaterFrame } from './water';

export { lookShares, treePass, treeProgram } from './trees';
export { waterDrawn, wakesDrawn } from './water';

export const INK = {
  /** A character's box, CSS px, at `zoom` and below; it grows by `grow` per zoom level to `most`. */
  char: { size: [8, 11], zoom: 16, grow: 1.1, most: 1.6 },
  /** The lattice's own unit, world px at zoom 0: rows double half a level after columns do. */
  unit: [1, 1.375 * Math.SQRT2],
  /** New rows and columns come in while the ones between them are this far apart, in characters. */
  arrive: [1.3, 1.65],
  /** The layer comes in over these zooms: below, a cell covers more than a character says. */
  zoom: [15, 16],
  /** Sites on screen at most; a larger screen spaces them wider. */
  sites: 80_000,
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
  crown: 0.6,
  woods: 0.15,
  water: 0.3,
  roof: 0.25,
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
  // A stream is often one cell wide: its strokes are the most of it.
  keep[classId('water_stream')] = 0.85;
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
/** Kept by crop stage and by whether the water draws itself (water.ts), which keeps none of them. */
const [bare, watered] = [false, true].map((water) =>
  [false, true].map((blades) =>
    keepBits(
      INK_TABLES.keep.map((keep, id) => {
        const matter = INK_TABLES.matter[id];
        return matter === Matter.crop && !blades
          ? 1
          : matter === Matter.water && water && keep < 0.5
            ? 0
            : keep;
      }),
    ),
  ),
) as [Int32Array[], Int32Array[]];
/** The glyph pass's cell bits for a crop stage: fields without blades keep all their own glyphs. */
export const inkCellBits = (stage: number, water = false): Int32Array =>
  (water ? watered : bare)[withBlades(stage) ? 1 : 0]!;

/** 0–1: how far the layer has faded in, this long after it first drew. */
export const inkArrival = (ms: number): number => smooth(0, INK.arriveMs, ms);

/** How strongly the layer draws at a camera zoom; 0 skips it. */
export const inkStrength = (zoom: number) => smooth(INK.zoom[0], INK.zoom[1], zoom);

export type InkLattice = {
  /** A character's box, device px. */
  char: [number, number];
  /** Columns and rows drawn, covering the screen and its margin. */
  sites: [number, number];
  /** Sites from one drawn column or row to the next: 2 while the odd ones haven't come in. */
  step: [number, number];
  /** The first drawn site's index (a multiple of `step`), and where it falls on screen, device px. */
  site0: [number, number];
  first: [number, number];
  /** Between drawn columns and rows, device px. */
  pitch: [number, number];
  /** 0–1: how far in the newest columns and rows are. */
  fade: [number, number];
};

/** A character's size over its smallest, at a camera zoom. */
export const charScale = (zoom: number): number =>
  Math.min(INK.char.most, INK.char.grow ** Math.max(0, zoom - INK.char.zoom));

/**
 * How many smallest characters' areas a drawn site covers when sites are closest: columns stand a
 * quarter of a character apart and rows half of one, each from `arrive` on and never both at once.
 */
const CLOSEST = (INK.arrive[0] / 4) * Math.SQRT2 * (INK.arrive[0] / 2);

/** Where the lattice falls for a view. `minSpread` widens it, for devices that draw fewer. */
export function inkLattice(
  view: Pick<View, 'camera' | 'dpr' | 'width' | 'height'>,
  minSpread = 1,
): InkLattice {
  const { camera, dpr, width, height } = view;
  const scale = charScale(camera.zoom);
  const [cw, ch] = INK.char.size.map((size) => size * scale) as [number, number];
  const chars = (width * height) / (dpr * dpr) / (cw * ch);
  const spread = Math.max(minSpread, Math.sqrt(chars / CLOSEST / INK.sites));
  const world = project(camera.lng, camera.lat, camera.zoom);
  const axis = (k: 0 | 1) => {
    const screen = k ? height : width;
    const char = k ? ch : cw;
    // What a character takes up. A wider spread leaves more room around it, and never enlarges it.
    const room = char * spread;
    // The finest characters are half of that apart, times `open`: 1 as they are born, 2 as the
    // next ones are.
    const level = camera.zoom + Math.log2((2 * INK.unit[k]) / room);
    const open = 2 ** (level - Math.floor(level));
    const fade = smooth(INK.arrive[0], INK.arrive[1], open);
    const step = fade <= INK.minFade ? 2 : 1;
    // Plants stand twice as close along a row as letters do (shaders/ink.ts).
    const pitch = (room / (k ? 2 : 4)) * open * step * dpr;
    const corner = Math.round(world[k] * dpr - screen / 2);
    const site0 = Math.floor(corner / pitch) - INK.margin;
    return {
      char: char * dpr,
      sites: Math.ceil(screen / pitch) + 2 * INK.margin,
      step,
      site0: site0 * step,
      first: site0 * pitch - corner,
      pitch,
      fade,
    };
  };
  const x = axis(0),
    y = axis(1);
  const both = (key: keyof typeof x): [number, number] => [x[key], y[key]];
  return {
    char: both('char'),
    sites: both('sites'),
    step: both('step'),
    site0: both('site0'),
    first: both('first'),
    pitch: both('pitch'),
    fade: both('fade'),
  };
}

/** Each blade glyph's strokes, in slot widths and heights: root, how far its tip leans, height. */
const BLADES = [
  [[0.5, 0, 1]],
  [
    [0.42, -0.26, 0.72],
    [0.56, 0.16, 1],
  ],
  [
    [0.4, -0.3, 0.66],
    [0.5, 0.02, 1],
    [0.6, 0.3, 0.78],
  ],
] as const;

/** Blades: strokes that narrow to a leaning tip, softer at the edges than any font's bar. */
function drawBlades(data: Uint8Array, stride: number, x0: number, w: number, h: number) {
  BLADES.forEach((strokes, slot) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let ink = 0;
        for (const [root, lean, tall] of strokes) {
          const up = (1 - (y + 0.5) / h) / tall;
          const half = up < 1 ? w * 0.085 * (1 - 0.75 * up ** 1.6) : -1;
          const away = Math.abs(x + 0.5 - w * (root + lean * up ** 1.5));
          ink = Math.max(ink, clamp01((half - away) / 1.6 + 0.5));
        }
        data[y * stride + x0 + slot * w + x] = Math.round(255 * ink);
      }
  });
}

/** The layer's characters, built on its first draw; `deletePrograms` lets them go. */
export function inkAtlas(gl: GL, programs: Programs, font: string): WebGLTexture {
  if (programs.inkAtlas) return programs.inkAtlas;
  const [w, h] = INK_SLOT;
  const atlas = buildGlyphAtlas(INK_GLYPHS, w, h, font);
  drawBlades(atlas.data, atlas.width, w, w, h);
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
  /** 0–1: how much of the sun the water throws back (passes.ts `Weather.sunGlint`, any quality). */
  sunGlint: number;
  /** What is out, and where it stands, for the boats' wakes. */
  agents: readonly VisibleAgent[];
  toCell: WaterFrame['toCell'];
  font: string;
  /** Leave the characters out: the whole frame becomes them (ascii.ts). */
  plain: boolean;
};

/** One even tone in place of the characters. */
function plainAtlas(gl: GL, programs: Programs, tone: number): WebGLTexture {
  const plain = (programs.plainAtlas ??= new Map());
  let texture = plain.get(tone);
  if (!texture)
    plain.set(tone, (texture = createTexture(gl, gl.R8, gl.RED, 1, 1, Uint8Array.of(tone))));
  return texture;
}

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
  const { char } = lattice;
  const sky = waterSky(view, frame.daylight, frame.moon, frame.sunGlint, char[0]);
  const atlas = inkAtlas(gl, programs, frame.font);
  const solid = (tone: number) => (frame.plain ? plainAtlas(gl, programs, tone) : atlas);
  waterPass(gl, programs, targets, colors, tables, { ...frame, char, sky, atlas: solid(50) });
  const sunDir: [number, number] = sunward
    ? [sunward[0] / flat, sunward[1] / flat]
    : [...DEFAULT_SUN];
  const strength = frame.strength * (1 - INK.rain * Math.min(1, weather.rain));
  const { matter } = INK_TABLES;
  roofPass(gl, programs, targets, colors, tables, {
    ...frame,
    char,
    atlas: solid(255),
    matter,
    sunDir,
    strength,
  });
  if (frame.plain) return;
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
      u_step: lattice.step,
      u_char: char,
      u_size: [view.width, view.height],
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_time: frame.time,
      u_moon: frame.moon,
      u_wind: weather.wind?.strength ?? 0,
      u_windDir: weather.wind?.dir ?? [1, 0],
      ...cursorUniforms(weather.cursorWind),
      u_colors: tables.colors,
      u_matter: matter,
      u_accent: colors.accent,
      u_cropTint: frame.crop?.tint ?? [1, 1, 1],
      u_cropBlades: withBlades(stage),
      u_noonLift: colors.noonLift,
      u_ground: colors.ground,
      u_onDark: frame.onDark,
      u_crownSun: sunward ?? [-Math.SQRT1_2, -Math.SQRT1_2, 0.7],
      u_strength: strength,
      u_veil: Math.min(1, weather.mist ?? 0) * INK.mist,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_subId: targets.sub.idTex,
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_atlas: atlas,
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
