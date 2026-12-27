/** What kind of place each part of the city is (`<city>.quarters.json`), for the ground to be drawn by. */
import { QUARTER_NAMES, quarterOf, type Quarters } from '@atlas/shared';
import { createTexture, type GL } from '../gpu';
import type { ProgramInfo } from '../program-info';
import type { DrawingFrame } from './frame';

/** A byte to a cell: which of `QUARTER_NAMES` it is. */
export function quarterTexels({ rows }: Quarters): Uint8Array {
  return Uint8Array.from(rows.join(''), (letter) =>
    QUARTER_NAMES.indexOf(quarterOf(letter).quarter),
  );
}

const texelsOf = new WeakMap<Quarters, Uint8Array>();

const NONE: Quarters = { bounds: [0, 0, 1, 1], rows: ['.'] };
type Held = { quarters?: WebGLTexture; soils?: WebGLTexture; of: Quarters | undefined };
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();

/** What goes with `quarters` for this program, and the first time with it: nothing yet. */
function heldFor(gl: GL, info: ProgramInfo, quarters: Quarters | undefined): Held {
  let known = held.get(info);
  if (known && known.of === quarters) return known;
  if (known?.quarters) gl.deleteTexture(known.quarters);
  if (known?.soils) gl.deleteTexture(known.soils);
  known = { of: quarters };
  held.set(info, known);
  return known;
}

function upload(gl: GL, rows: readonly string[], texels: Uint8Array): WebGLTexture {
  gl.activeTexture(gl.TEXTURE0);
  return createTexture(gl, gl.R8, gl.RED, rows[0]!.length, rows.length, texels);
}

/** Where the grid lies on the canvas, whose px are as many degrees everywhere in so small a view. */
function placeOf({ bounds }: Quarters, { placement, view, grid }: DrawingFrame) {
  const px = (lng: number, lat: number) => {
    const [col, row] = placement.toCell(lng, lat);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  const [west, south, east, north] = bounds;
  const [from, to] = [px(west, north), px(east, south)];
  return [from[0], from[1], 1 / (to[0] - from[0]), 1 / (to[1] - from[1])];
}

/** What `soilGlsl` asks for: the same in every year. */
export function soilUniforms(gl: GL, info: ProgramInfo, frame: DrawingFrame) {
  const known = heldFor(gl, info, frame.quarters);
  const { quarters: of = NONE } = frame;
  const { plain, upland, shares } = of.soils ?? { plain: [0, 0, 0], upland: [0, 0, 0], shares: ['0'] }; // prettier-ignore
  if (!known.soils) {
    known.soils = upload(gl, shares, Uint8Array.from(shares.join(''), (share) => Math.round((Number(share) * 255) / 9))); // prettier-ignore
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  return {
    u_uplands: known.soils,
    u_soilPlace: placeOf(of, frame),
    u_soils: [...plain, ...upland],
  };
}

/** What `quarterAtGlsl` and `lampQuarterGlsl` ask for. In a past year nobody knows what stood where. */
export function quarterPlace(gl: GL, info: ProgramInfo, frame: DrawingFrame) {
  const known = heldFor(gl, info, frame.quarters);
  const of = frame.quarters ?? NONE;
  if (!known.quarters) {
    // Each program has a texture of its own, all of them with the same in it.
    let texels = texelsOf.get(of);
    if (!texels) texelsOf.set(of, (texels = quarterTexels(of)));
    known.quarters = upload(gl, of.rows, texels);
  }
  const nowhere = frame.past || !frame.quarters;
  return {
    u_quarters: known.quarters,
    u_quarterPlace: nowhere ? [0, 0, 0, 0] : placeOf(of, frame),
  };
}

/** What `quarterAtGlsl` and `soilGlsl` ask for. */
export const quarterUniforms = (gl: GL, info: ProgramInfo, frame: DrawingFrame) => ({
  ...soilUniforms(gl, info, frame),
  ...quarterPlace(gl, info, frame),
});
