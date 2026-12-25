/**
 * What each character shows once buildings lean (shaders/drawings/tilt.ts), one texel a character:
 * worked out before the ground is drawn, for the roofs and walls (drawings/roofs.ts), the trees and
 * all who go by behind them. Loaded with the drawings, and linked only once somebody tilts the map.
 */
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { leansFragment, tiltFragment } from '../shaders/drawings/tilt';
import { fullscreenVertex } from '../shaders/fullscreen';
import type { Tilt } from '../tilt';
import { drawingUniforms, Marked, type Drawing, type DrawingFrame } from './frame';

export type ShownTarget = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  size: string;
  marks?: WebGLRenderbuffer;
  /** How many other things have told where they are seen, for whoever reads it to notice new ones. */
  told?: number;
};
const held = new WeakMap<Programs, ShownTarget>();

export const linkTilt = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-tilt', fullscreenVertex, tiltFragment);

export const linkLeans = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-leans', fullscreenVertex, leansFragment);

/** The last one worked out, for whoever reads it back. */
export const shownOf = (programs: Programs): ShownTarget | undefined => held.get(programs);

const lens = ({ middle, each }: Tilt) => [...middle, each];

/** What `tiltGlsl` and `leaningGlsl` ask for: without what a frame shows (`DrawingFrame`), nothing leans. */
export const tiltUniforms = ({ glyphTex }: CellTargets, { tilt, shown }: DrawingFrame) => ({
  u_tilt: tilt && shown ? lens(tilt) : [0, 0, 0],
  u_shown: shown ?? glyphTex,
});

/** Works it out for this frame, and returns it. Leaves the framebuffer it found bound. */
export function findShown(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  look: ArrayLike<number>,
  /** What a river under the streets goes by (low.ts `lowUniforms`). */
  low: Record<string, unknown> = {},
): WebGLTexture | undefined {
  const program = linkTilt(gl, programs);
  if (!program || !frame.tilt) return undefined;
  const size = frame.slots.join();
  let target = held.get(programs);
  if (target?.size !== size) {
    if (target) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    }
    const texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...frame.slots);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    held.set(programs, (target = { texture, framebuffer, size }));
  }
  target.told = 0;
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  if (target.marks !== frame.marks) {
    // What else stands tells of itself where the picks have it on top (upright.ts).
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, frame.marks); // prettier-ignore
    target.marks = frame.marks;
  }
  gl.useProgram(program.program);
  const base = targets.subBase;
  setChangedUniforms(
    program,
    {
      ...drawingUniforms(targets, frame),
      ...low,
      u_tilt: lens(frame.tilt),
      u_subClass: base.classTex,
      u_subAttr: base.attrTex,
      u_look: look,
      u_crowns: targets.sub.classTex,
      u_crownAttr: targets.sub.attrTex,
      u_meterOrigin: frame.lighting.u_meterOrigin,
      u_meterStep: frame.lighting.u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  return target.texture;
}

/** Marks where a building is seen that leans, for what lies on the ground there to keep off. */
export const markLeans: Drawing = (gl, programs, _targets, { shown }) => {
  const program = shown && linkLeans(gl, programs);
  if (!program) return;
  gl.useProgram(program.program);
  setChangedUniforms(program, { u_shown: shown }, programs.fullUniforms);
  gl.bindVertexArray(programs.emptyVao);
  gl.colorMask(false, false, false, false);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.ALWAYS, Marked.leans, Marked.leans);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  gl.colorMask(true, true, true, true);
};
