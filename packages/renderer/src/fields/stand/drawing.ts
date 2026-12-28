/**
 * Stands the crops up on a map that leans (shader.ts), over the flat ones that ../drawing.ts has just
 * drawn. Nothing of this is linked or drawn while the map is flat, nor where nothing tall is in view.
 */
import { copyPicks, Marked, type DrawingFrame } from '../../drawings/frame';
import { shownOf, tiltUniforms } from '../../drawings/tilt';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../../gpu';
import type { Programs } from '../../gpu-context';
import { optionalProgram } from '../../optional-programs';
import { fullscreenVertex } from '../../shaders/fullscreen';
import { sunward } from '../../sunlight';
import { raisedOf } from '../../tilt';
import { Look } from '../farms';
import { HEDGE_TEXEL } from '../hedges';
import { PATCH } from '../plots';
import { HEDGE_HIGH, HUT_HIGH, tallestOf } from './heights';
import { standFragment, tallFragment } from './shader';

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer; size: string };
const held = new WeakMap<Programs, Target>();
function targetOf(gl: GL, programs: Programs, slots: DrawingFrame['slots']): Target {
  const size = slots.join();
  const known = held.get(programs);
  if (known?.size === size) return known;
  if (known) {
    gl.deleteTexture(known.texture);
    gl.deleteFramebuffer(known.framebuffer);
  }
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const target = { texture, framebuffer, size };
  held.set(programs, target);
  return target;
}

/** The highest that anything in a block is, m: its texels are never written to again (../drawing.ts `Patch`). */
const tallest = new WeakMap<Uint8Array, number>();
export function highestIn(texels: Uint8Array): number {
  let most = tallest.get(texels);
  if (most !== undefined) return most;
  const dice = HEDGE_TEXEL * 4;
  most = texels[dice] || texels[dice + 1] ? HEDGE_HIGH : 0;
  for (let row = 0; row < PATCH.rows; row++)
    for (let col = 0; col < 3; col++) {
      const at = (row * PATCH.cols + col * PATCH.plot) * 4;
      for (const look of [texels[at]!, texels[at + 6]!])
        most = Math.max(most, look === Look.yard ? HUT_HIGH.ridge : tallestOf(look));
    }
  tallest.set(texels, most);
  return most;
}

export function drawStanding(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  patches: readonly { texels: Uint8Array }[],
  /** What the flat fields were drawn with. */
  uniforms: Record<string, unknown>,
): void {
  const top = patches.reduce((most, { texels }) => Math.max(most, highestIn(texels)), 0);
  standUp(gl, programs, targets, frame, top, { ...uniforms, u_lit: 1 }, () => {
    const tall = optionalProgram(gl, programs, 'ink-crops-tall', fullscreenVertex, tallFragment);
    if (!tall) return false;
    gl.useProgram(tall.program);
    const { u_tilt } = tiltUniforms(targets, frame);
    setChangedUniforms(tall, { ...uniforms, u_tilt }, programs.fullUniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  });
}

/** Stands up whatever `fill` says the height of, a texel a character (shader.ts `tallFragment`): at most `top` m. */
export function standUp(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  top: number,
  /** Those of `drawingUniforms` at least, and `u_lit`. */
  uniforms: Record<string, unknown>,
  /** Draws it, into what is bound by then; false while it can't yet. */
  fill: () => boolean,
): void {
  const shown = shownOf(programs);
  if (!top || !shown) return;
  const stand = optionalProgram(gl, programs, 'ink-crops', fullscreenVertex, standFragment);
  if (!stand) return;
  const { texture, framebuffer } = targetOf(gl, programs, frame.slots);
  const leans = tiltUniforms(targets, frame);
  gl.bindVertexArray(programs.emptyVao);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  if (!fill()) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
    return;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  copyPicks(gl, frame);
  gl.useProgram(stand.program);
  setChangedUniforms(
    stand,
    {
      ...uniforms,
      ...leans,
      u_day: frame.daylight,
      u_tall: texture,
      u_flat: frame.picks,
      u_top: raisedOf(top),
      u_sun: sunward(frame.sun),
      u_tells: false,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.STENCIL_TEST);
  const mark = Marked.stands | Marked.leans;
  gl.stencilFunc(gl.ALWAYS, mark, mark);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  // The same characters once more, for all who ask what is seen where (drawings/upright.ts).
  gl.bindFramebuffer(gl.FRAMEBUFFER, shown.framebuffer);
  gl.depthFunc(gl.EQUAL);
  // It is what is drawn into, so it can't be read.
  setChangedUniforms(stand, { u_shown: targets.glyphTex, u_tells: true }, programs.fullUniforms);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  shown.told = (shown.told ?? 0) + 1;
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  gl.depthFunc(gl.LESS);
  gl.disable(gl.DEPTH_TEST);
}
