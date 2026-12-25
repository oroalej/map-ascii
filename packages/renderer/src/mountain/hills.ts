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
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lightWay } from '../sunlight';
import { overUniforms } from './dawn-drawing';
import { lies, smoothTexture } from './drawing';
import { anyIn, blocksOf, spanOf, type Blocks } from './ground';
import { hillFragment } from './hills-shader';
import type { MountainShadow } from './horizon';

export const HILLS = {
  /** The steepest that a texel tells, m to a m. */
  steepest: 1.5,
  /**
   * How much of the lie of the whole mountainside is left, and how many cells to each side that is
   * looked at over: with all of it one side of a mountain would be black all morning and bright all
   * afternoon, and its ridges and ravines lost in that. They stand out so much more for it.
   */
  broad: 0.3,
  over: 4,
  fine: 2.1,
  /**
   * By day a ravine is darker than a ridge wherever the sun stands, as less of the sky lights it: with
   * the sun overhead that is all there is. How much, how many m higher or lower than the land around
   * makes all of it, and how many cells to each side that is.
   */
  sky: 0.55,
  deep: 45,
  wide: 5,
  /** Ground no steeper than this anywhere is not worth a pass. */
  least: 0.1,
  /**
   * The lower the sun, the more a slope makes of it, down to where the sine of its altitude is this:
   * any more, and all of the mountain would be black or white.
   */
  low: 0.4,
  gain: 1.35,
  /** What the moon does, of what the sun does. */
  moon: 0.7,
  /** The sun is as gold as its light on the clouds up to so high, degrees. */
  gold: [4, 16],
  /** From where one looks at trees and houses to where one looks at slopes, m to a character. */
  afar: [5, 16],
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
  // The steps of the heights would show as terraces.
  const heights = blurred(hillHeights(hills), cols, rows, 1);
  const rise = (dx: number, dy: number, cell: number) =>
    heights.map((_, i) => {
      const [col, row] = [i % cols, Math.floor(i / cols)];
      const [west, east] = [Math.max(0, col - dx), Math.min(cols - 1, col + dx)],
        [north, south] = [Math.max(0, row - dy), Math.min(rows - 1, row + dy)];
      const far = (east - west + south - north) * cell;
      return (heights[south * cols + east]! - heights[north * cols + west]!) / far;
    });
  const data = new Uint8Array(cols * rows * 4).fill(128);
  [rise(1, 0, wide / cols), rise(0, 1, high / rows)].forEach((slope, channel) => {
    const broad = blurred(blurred(slope, cols, rows, HILLS.over), cols, rows, HILLS.over);
    slope.forEach((own, i) => {
      const seen = HILLS.broad * broad[i]! + HILLS.fine * (own - broad[i]!);
      data[4 * i + channel] = signed(seen / HILLS.steepest);
    });
  });
  const around = blurred(heights, cols, rows, HILLS.wide);
  heights.forEach((own, i) => (data[4 * i + 2] = signed((own - around[i]!) / HILLS.deep)));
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
const signed = (value: number) => 128 + Math.round(127 * Math.max(-1, Math.min(1, value)));

/** The mean of `over` cells to every side, by rows and then by columns; at the edge of those there are. */
function blurred(values: Float32Array, cols: number, rows: number, over: number): Float32Array {
  const along = (from: Float32Array, count: number, lines: number, step: number, line: number) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      let sum = 0,
        held = 0;
      for (let i = -over; i < count; i++) {
        if (i + over < count) {
          sum += from[l * line + (i + over) * step]!;
          held++;
        }
        if (i - over - 1 >= 0) {
          sum -= from[l * line + (i - over - 1) * step]!;
          held--;
        }
        if (i >= 0) to[l * line + i * step] = sum / held;
      }
    }
    return to;
  };
  return along(along(values, cols, rows, 1, cols), rows, cols, cols, 1);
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

/** `shadow` is the mountain's own (horizon.ts), over the same bounds: no sun falls on a slope that lies in it. */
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
  copyPicks(gl, frame);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(field, frame),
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
