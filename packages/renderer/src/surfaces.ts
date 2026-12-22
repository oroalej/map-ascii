/**
 * The surfaces drawn over the finished cells: water (water.ts) and roofs (roof-paint.ts) here, trees
 * (trees.ts) after them. This module says how they come in, and how much of their own glyphs the
 * cells keep under them. Loaded on its own after the first frame, so it is outside the startup
 * download; without it the cells alone make the map.
 */
import { classId, MAX_CLASSES, roofClasses, type RenderClass } from './classes';
import { CROP_STAGE, DEFAULT_SUN, type GlyphTables } from './glyphs/select';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';
import { KEEP_SHIFT } from './life/config';
import type { VisibleAgent } from './life/simulate';
import type { Sun } from './life/sun';
import { lifeCellBits, sunVector, type FrameLighting, type Weather } from './passes';
import { roofPass } from './roof-paint';
import type { ThemeUniforms } from './theme-uniforms';
import { waterPass, waterSky, type WaterFrame } from './water';

export { lookShares, treePass, treeProgram } from './trees';
export { waterDrawn, wakesDrawn } from './water';

export const SURFACES = {
  /** They come in over these zooms: below, a cell covers more than a surface can show. */
  zoom: [15, 16],
  /** They fade in over this long when they first draw, ms. */
  arriveMs: 500,
  /** How much of the roofs' paint heavy rain hides. */
  rain: 0.3,
} as const;

/** How much of its own glyphs a class keeps under its surface: the rest would only speckle it. */
const KEEP: readonly (readonly [number, readonly RenderClass[]])[] = [
  [0.12, ['grass', 'park', 'planting', 'pitch']],
  [0.6, ['tree_crown']],
  [0.15, ['trees', 'shrubs']],
  [0.3, ['water_river', 'water_area', 'water_sea']],
  // A stream is often one cell wide: its strokes are the most of it.
  [0.85, ['water_stream']],
  [0.25, roofClasses],
  [0.25, ['farmland']],
  // Curbs and road paint, a pixel wide on the fine cells, step less harshly when they're softer.
  [0.6, ['road_major', 'road_mid', 'road_minor', 'path']],
];

/** Those shares packed over the glyph pass's cell bits (life/config.ts `KEEP_SHIFT`). */
function keepBits(green: boolean, water: boolean): Int32Array {
  const keep = new Float32Array(MAX_CLASSES).fill(1);
  for (const [share, names] of KEEP) for (const name of names) keep[classId(name)] = share;
  if (!green) keep[classId('farmland')] = 1;
  if (water)
    for (const name of ['water_river', 'water_area', 'water_sea'] as const) keep[classId(name)] = 0;
  return lifeCellBits.map((bits, id) => bits | (Math.round(keep[id]! * 127) << KEEP_SHIFT));
}
/** By whether the fields are green, and by whether the water draws itself (water.ts). */
const kept = [false, true].map((green) => [false, true].map((water) => keepBits(green, water)));

/**
 * The glyph pass's cell bits for a crop stage: flooded and bare fields keep all their own glyphs.
 */
export function surfaceCellBits(stage: number, water = false): Int32Array {
  const green = stage < 0 || stage === CROP_STAGE.growing || stage === CROP_STAGE.ripe;
  return kept[Number(green)]![Number(water)]!;
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 0–1: how far a layer has faded in, this long after it first drew. */
export const surfaceArrival = (ms: number): number => smooth(0, SURFACES.arriveMs, ms);

/** How strongly the surfaces draw at a camera zoom; 0 skips them. */
export const surfaceStrength = (zoom: number) => smooth(SURFACES.zoom[0], SURFACES.zoom[1], zoom);

export type SurfaceFrame = {
  view: View;
  grid: Grid;
  time: number;
  daylight: number;
  moon: number;
  sun: Sun | null;
  weather: Weather;
  lighting: FrameLighting;
  onDark: boolean;
  /** 0–1: `surfaceStrength`, as far as they have arrived. */
  strength: number;
  /** 0–1: how much of the sun the water throws back (passes.ts `Weather.sunGlint`, any quality). */
  sunGlint: number;
  /** What is out, and where it stands, for the boats' wakes. */
  agents: readonly VisibleAgent[];
  toCell: WaterFrame['toCell'];
};

/** Draw the water and the roofs over the glyph pass's frame. Leaves blending off. */
export function surfacePass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  colors: ThemeUniforms,
  tables: Pick<GlyphTables, 'colors'>,
  frame: SurfaceFrame,
): void {
  if (frame.strength <= 0) return;
  const { view, weather, sun } = frame;
  const sky = waterSky(view, frame.daylight, frame.moon, frame.sunGlint);
  waterPass(gl, programs, targets, colors, tables, { ...frame, sky });
  const sunward = sun && sun.altitude > 0 ? sunVector(sun) : null;
  const flat = sunward ? Math.hypot(sunward[0], sunward[1]) || 1 : 1;
  roofPass(gl, programs, targets, colors, tables, {
    ...frame,
    sunDir: sunward ? [sunward[0] / flat, sunward[1] / flat] : DEFAULT_SUN,
    strength: frame.strength * (1 - SURFACES.rain * Math.min(1, weather.rain)),
  });
}
