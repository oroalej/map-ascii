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

/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, { texture: WebGLTexture; of: Quarters | undefined }>();

/** What `quarterGlsl` asks for. Without any, all of it is open country, which looks as it always did. */
export function quarterUniforms(
  gl: GL,
  info: ProgramInfo,
  { quarters, placement, view, grid }: DrawingFrame,
) {
  let known = held.get(info);
  if (!known || known.of !== quarters) {
    if (known) gl.deleteTexture(known.texture);
    gl.activeTexture(gl.TEXTURE0);
    const size = quarters ? ([quarters.rows[0]!.length, quarters.rows.length] as const) : ([1, 1] as const); // prettier-ignore
    const texels = quarters ? quarterTexels(quarters) : new Uint8Array(1);
    known = { texture: createTexture(gl, gl.R8, gl.RED, ...size, texels), of: quarters };
    held.set(info, known);
  }
  const px = (lng: number, lat: number) => {
    const [col, row] = placement.toCell(lng, lat);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  const [west, south, east, north] = quarters?.bounds ?? [0, 0, 1, 1];
  const from = px(west, north),
    to = px(east, south);
  return {
    u_quarters: known.texture,
    u_quarterPlace: [from[0], from[1], 1 / (to[0] - from[0]), 1 / (to[1] - from[1])],
  };
}
