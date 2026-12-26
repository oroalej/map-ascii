/**
 * The light on a mountain's slopes (SPEC.md §4 "Hills with light and shade"): a ridge is bright where
 * it faces the sun and dark on its far side, by how steep the ground is there and which way it falls
 * (`<city>.hills.json`). It is put on the characters of all that stands still, only while those are
 * drawn anew, so it costs nothing from one frame to the next.
 */
import { hillHeights, type Hills, type Relief } from '@atlas/shared';
import { characterMeters, ramp, Stuff, STUFFS } from '../characters';
import { classId, MAX_CLASSES } from '../classes';
import { copyPicks, drawingUniforms, type Drawing, type DrawingFrame } from '../drawings/frame';
import { setChangedUniforms, type GL } from '../gpu';
import { fogHueUniforms } from '../life/fog-hues';
import type { LngLatBounds } from '../life/procession';
import { clamp } from '../math';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lightWay } from '../sunlight';
import { overUniforms } from './dawn-drawing';
import { lies, smoothTexture } from './drawing';
import { anyIn, blocksOf, placeOf, spanOf, type Blocks } from './ground';
import { hillFragment } from './hills-shader';
import type { MountainShadow } from './horizon';

export const HILLS = {
  /** The steepest that a texel tells, m to a m. */
  steepest: 1.5,
  /**
   * How much of the lie of the whole mountainside is left, and how far to each side that is looked at
   * over, m: with all of it one side of a mountain would be black all morning and bright all
   * afternoon, and its ridges and ravines lost in that. They stand out so much more for it.
   */
  broad: 0.35,
  over: 180,
  fine: 2.6,
  /**
   * By day a ravine is darker than a ridge wherever the sun stands, as less of the sky lights it: with
   * the sun overhead that is all there is. How much, and of the land around and of the very crest or
   * bed: how much of it is by that, how many m higher or lower make all of it, and how far to each side
   * that is looked at, m.
   */
  sky: 0.95,
  around: { part: 0.55, deep: 25, wide: 150 },
  crest: { part: 0.45, deep: 9, wide: 60 },
  /** Ground no steeper than this anywhere is not worth a pass. */
  least: 0.1,
  /**
   * The lower the sun, the more a slope makes of it, down to where the sine of its altitude is this:
   * any more, and all of the mountain would be black or white.
   */
  low: 0.4,
  gain: 1.2,
  /** What the moon does, of what the sun does. */
  moon: 0.7,
  /** The sun is as gold as its light on the clouds up to so high, degrees. */
  gold: [4, 16],
  /** From where one looks at trees and houses to where one looks at slopes, m to a character. */
  afar: [2, 7.5],
} as const;

/** Four bytes a texel, 128 at none: how far the ground rises to the east and to the south, and how far it stands out of the land around; the last is spare. */
export type HillField = {
  bounds: Hills['bounds'];
  cols: number;
  rows: number;
  data: Uint8Array;
  blocks: Blocks;
};

export function hillField(hills: Hills): HillField {
  const { bounds, cols, rows } = hills;
  const [wide, high] = spanOf(hills);
  const heights = hillHeights(hills);
  const cells = (far: number) => Math.round((far * cols) / wide);
  const rise = (dx: number, dy: number, cell: number) => {
    const slope = new Float32Array(heights.length);
    for (let row = 0, i = 0; row < rows; row++)
      for (let col = 0; col < cols; col++, i++) {
        const west = Math.max(0, col - dx),
          east = Math.min(cols - 1, col + dx),
          north = Math.max(0, row - dy),
          south = Math.min(rows - 1, row + dy);
        slope[i] =
          (heights[south * cols + east]! - heights[north * cols + west]!) /
          ((east - west + south - north) * cell);
      }
    return slope;
  };
  const data = new Uint8Array(cols * rows * 4).fill(128);
  [rise(1, 0, wide / cols), rise(0, 1, high / rows)].forEach((slope, channel) => {
    const over = cells(HILLS.over);
    const broad = blurred(blurred(slope, cols, rows, over), cols, rows, over);
    slope.forEach((own, i) => {
      const seen = HILLS.broad * broad[i]! + HILLS.fine * (own - broad[i]!);
      data[4 * i + channel] = signed(seen / HILLS.steepest);
    });
  });
  const { around, crest } = HILLS;
  const [land, side] = [around, crest].map((of) => blurred(heights, cols, rows, cells(of.wide)));
  for (let i = 0; i < heights.length; i++) {
    const own = heights[i]!;
    const [far, near] = [(own - land![i]!) / around.deep, (own - side![i]!) / crest.deep];
    data[4 * i + 2] = signed(around.part * clamp(far, -1, 1) + crest.part * clamp(near, -1, 1));
  }
  const least = (127 * HILLS.least) / HILLS.steepest;
  return {
    bounds,
    cols,
    rows,
    data,
    blocks: blocksOf(cols, rows, (i) => Math.hypot(data[4 * i]! - 128, data[4 * i + 1]! - 128) > least), // prettier-ignore
  };
}

/** -1 to 1 as a byte. */
const signed = (value: number) => 128 + Math.round(127 * clamp(value, -1, 1));

/** The mean of `over` cells to every side, by rows and then by columns; at the edge of those there are. */
function blurred(values: Float32Array, cols: number, rows: number, over: number): Float32Array {
  const across = new Float32Array(values.length),
    all = new Float32Array(values.length);
  for (let start = 0; start < values.length; start += cols) {
    let sum = 0,
      held = 0;
    for (let i = -over; i < cols; i++) {
      if (i + over < cols) {
        sum += values[start + i + over]!;
        held++;
      }
      if (i - over > 0) {
        sum -= values[start + i - over - 1]!;
        held--;
      }
      if (i >= 0) across[start + i] = sum / held;
    }
  }
  // Row by row here as well, which is some times as fast as down each column.
  const sums = new Float64Array(cols);
  let held = 0;
  for (let row = -over; row < rows; row++) {
    const [comes, goes] = [(row + over) * cols, (row - over - 1) * cols];
    if (row + over < rows) {
      for (let i = 0; i < cols; i++) sums[i]! += across[comes + i]!;
      held++;
    }
    if (goes >= 0) {
      for (let i = 0; i < cols; i++) sums[i]! -= across[goes + i]!;
      held--;
    }
    if (row >= 0) for (let i = 0; i < cols; i++) all[row * cols + i] = sums[i]! / held;
  }
  return all;
}

/** Whether a view has any slope that shows. */
export const hillsIn = (field: HillField, view: LngLatBounds) => anyIn(field, field.blocks, view);

/** The way to the light over the ground, east and south, longer the more a slope makes of it, and how gold that is. */
export function hillLight(
  frame: Pick<DrawingFrame, 'sun' | 'sunAt' | 'moonCast' | 'daylight' | 'weather'>,
): { way: [number, number]; gold: number; sky: number } {
  const { sunAt, moonCast, daylight } = frame;
  const [x, y] = lightWay({ ...frame, sun: sunAt ?? frame.sun });
  const sun = sunAt?.altitude ?? -90;
  /** How much a slope makes of a light that stands so high, degrees. */
  const slants = (altitude: number) => {
    const up = (Math.PI / 180) * Math.max(0, altitude);
    return Math.cos(up) / Math.max(HILLS.low, Math.sin(up));
  };
  const moon = moonCast ? HILLS.moon * moonCast.shade * slants(moonCast.altitude) : 0;
  const far = Math.max(daylight * slants(sun), (1 - daylight) * moon);
  return {
    way: [x * far, y * far],
    sky: HILLS.sky * daylight,
    gold: daylight * (1 - ramp(sun, HILLS.gold)),
  };
}

/** What has characters that stand closer or thinner by the light: 1 what grows, 2 woods; the rest only its color. */
const growing = new Int32Array(MAX_CLASSES);
for (const [name, stuff] of Object.entries(STUFFS))
  if (stuff === Stuff.earth || stuff === Stuff.grass || stuff === Stuff.crop)
    growing[classId(name)] = 1;
growing[classId('trees')] = 2;

const textures = new WeakMap<ProgramInfo, { texture: WebGLTexture; of: HillField }>();
function hillTexture(gl: GL, info: ProgramInfo, field: HillField) {
  const known = textures.get(info);
  if (known?.of === field) return known.texture;
  if (known) gl.deleteTexture(known.texture);
  const texture = smoothTexture(gl, gl.RGBA8, gl.RGBA, field.cols, field.rows, field.data);
  textures.set(info, { texture, of: field });
  return texture;
}

/** `shadow` is the mountain's own (horizon.ts), over the relief's bounds: no sun falls on a slope that lies in it. */
export function drawHills(
  [gl, programs, targets, frame]: Parameters<Drawing>,
  field: HillField,
  relief: Relief,
  shadow: MountainShadow,
): void {
  const { way, gold, sky } = hillLight(frame);
  if (frame.focused || Math.hypot(...way) + sky < 0.05) return;
  const info = optionalProgram(gl, programs, 'ascii-hills', fullscreenVertex, hillFragment);
  if (!info) return;
  const [left, top] = placeOf(relief, field.bounds[0], field.bounds[3]),
    [right, bottom] = placeOf(relief, field.bounds[2], field.bounds[1]);
  copyPicks(gl, frame);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(relief, frame),
      u_part: [left, top, right - left, bottom - top],
      ...overUniforms(gl, programs, relief, shadow),
      ...fogHueUniforms(frame),
      u_picks: frame.picks,
      u_hills: hillTexture(gl, info, field),
      u_way: way,
      u_sky: sky,
      u_gold: gold,
      u_afar: ramp(characterMeters(frame.view.camera), HILLS.afar),
      u_growing: growing,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
