/**
 * What is drawn over the finished cells: trees (trees.ts). This module says how they and the streets
 * come in, and how much of their own glyphs the cells keep under them. Loaded on its own after the
 * first frame, so it is outside the startup download; without it the cells alone make the map.
 */
import { classId, MAX_CLASSES, type RenderClass } from './classes';
import { CROP_STAGE } from './glyphs/select';
import { KEEP_SHIFT } from './life/config';
import { lifeCellBits } from './passes';

export { clearCrowns } from './trees';
export { bareTrees, cityTrees, treeAt } from './species';

export const SURFACES = {
  /** They come in over these zooms: below, a cell covers more than a surface can show. */
  zoom: [15, 16],
  /** They fade in over this long when they first draw, ms. */
  arriveMs: 500,
} as const;

/** How much of its own glyphs a class keeps under its surface: the rest would only speckle it. */
const KEEP: readonly (readonly [number, readonly RenderClass[]])[] = [
  [0.12, ['grass', 'park', 'planting', 'pitch']],
  [0.6, ['tree_crown']],
  [0.15, ['trees', 'shrubs']],
  [0.3, ['water_river', 'water_area', 'water_sea']],
  [0.2, ['river_bed']],
  // A stream is often one cell wide: its strokes are the most of it.
  [0.85, ['water_stream']],
  [0.25, ['farmland']],
  // Curbs and road paint, a pixel wide on the fine cells, step less harshly when they're softer.
  [0.6, ['road_major', 'road_mid', 'road_minor', 'path']],
];

/** Those shares packed over the glyph pass's cell bits (life/config.ts `KEEP_SHIFT`). */
function keepBits(green: boolean): Int32Array {
  const keep = new Float32Array(MAX_CLASSES).fill(1);
  for (const [share, names] of KEEP) for (const name of names) keep[classId(name)] = share;
  if (!green) keep[classId('farmland')] = 1;
  return lifeCellBits.map((bits, id) => bits | (Math.round(keep[id]! * 127) << KEEP_SHIFT));
}
/** By whether the fields are green. */
const kept = [false, true].map(keepBits);

/**
 * The glyph pass's cell bits for a crop stage: flooded and bare fields keep all their own glyphs.
 */
export function surfaceCellBits(stage: number): Int32Array {
  const green = stage < 0 || stage === CROP_STAGE.growing || stage === CROP_STAGE.ripe;
  return kept[Number(green)]!;
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 0–1: how far a layer has faded in, this long after it first drew. */
export const surfaceArrival = (ms: number): number => smooth(0, SURFACES.arriveMs, ms);

/** How strongly the surfaces draw at a camera zoom; 0 skips them. */
export const surfaceStrength = (zoom: number) => smooth(SURFACES.zoom[0], SURFACES.zoom[1], zoom);
