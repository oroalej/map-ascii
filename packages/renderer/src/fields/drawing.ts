/** Puts the paddies on the map (shader.ts), over the farmland's own characters. */
import { characterMeters } from '../characters';
import type { DrawingFrame } from '../drawings/frame';
import { drawingUniforms, windUniforms } from '../drawings/frame';
import { soilUniforms } from '../drawings/quarters';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { mirrorUniforms, type Moment } from './mirror';
import { PATCH, placeOf, SHEET } from './plots';
import { paddyFragment } from './shader';

/** Up to so much ground to a character, m, a plot is still a patch of more than one. */
export const FARTHEST = 12;

/** A block in view, and its texels, which nobody changes any more: new ones are another array. */
export type Patch = { block: readonly [number, number]; texels: Uint8Array };

type Held = { texture: WebGLTexture; sent: Map<number, Uint8Array> };
/** Goes with the program, and so with the context. */
const holds = new WeakMap<ProgramInfo, Held>();

export function drawPaddies(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  patches: () => readonly Patch[],
  moment: Moment,
): void {
  if (characterMeters(frame.view.camera) > FARTHEST) return;
  const info = optionalProgram(gl, programs, 'ink-paddies', fullscreenVertex, paddyFragment);
  if (!info) return;
  let held = holds.get(info);
  if (!held) {
    const texture = createTexture(gl, gl.RGBA8, gl.RGBA, SHEET.cols, SHEET.rows);
    holds.set(info, (held = { texture, sent: new Map() }));
  }
  const { texture, sent } = held;
  let bound = false;
  for (const { block, texels } of patches()) {
    const [x, y] = placeOf(block);
    const key = y * SHEET.cols + x;
    const known = sent.get(key);
    if (known === texels || known?.every((byte, i) => byte === texels[i])) continue;
    if (!bound) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      bound = true;
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, PATCH.cols, PATCH.rows, gl.RGBA, gl.UNSIGNED_BYTE, texels); // prettier-ignore
    sent.set(key, texels);
  }
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...windUniforms(frame),
      ...mirrorUniforms(frame, moment),
      u_rain: frame.time ? frame.weather.rain : 0,
      u_plots: texture,
      ...soilUniforms(gl, info, frame),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
