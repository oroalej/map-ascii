/**
 * From one look of the ground to the next. Some of what the map draws comes or goes at one zoom, for all
 * of the screen at once: streets are lines from there on, trees draw themselves, there is room for kerbs,
 * a character is a pixel wider. The ground's characters from just before are then kept, follow the camera
 * over the new ones, and give way to them one by one in a scattered order. So a zoom has no frame in which
 * the whole picture turns into another. Wet streets, the river and whoever moves are drawn after it.
 */
import type { CameraState } from '@atlas/shared';
import { characterMeters, FITS, isFar, PLANTS, treesShow } from '../characters';
import { asciiBox } from '../ascii';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { morphMapping } from '../morph';
import { optionalProgram } from '../optional-programs';
import { fullscreenVertex } from '../shaders/fullscreen';
import { cellHashGlsl } from '../shaders/hash';
import type { View } from '../grid';
import type { Drawing, DrawingFrame } from './frame';

export const HANDOVER = {
  /** How long it takes, s. */
  seconds: 0.32,
  /** And in how much of a zoom level it is over in any case: the kept characters get too coarse. */
  zooms: 0.4,
} as const;

export const handoverFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_was;       // the characters from before
uniform vec2 u_box;
uniform vec2 u_offset;
uniform ivec2 u_base;
uniform vec2 u_wasBox;
uniform vec2 u_wasOffset;
uniform float u_scale;         // where a canvas px of now was: px * scale + moved
uniform vec2 u_moved;
uniform float u_done;          // 0-1: how many have given way
out vec4 o_pick;
${cellHashGlsl}
void main() {
  uint hash = cellHash(((u_base + ivec2(gl_FragCoord.xy)) & 4095) + ivec2(1201, 67));
  if (float(hash & 255u) / 256.0 < u_done) discard;
  vec2 mid = floor(gl_FragCoord.xy) * u_box - u_offset + 0.5 * u_box;
  ivec2 slot = ivec2(floor((mid * u_scale + u_moved + u_wasOffset) / u_wasBox));
  if (any(lessThan(slot, ivec2(0))) || any(greaterThanEqual(slot, textureSize(u_was, 0)))) discard;
  o_pick = texelFetch(u_was, slot, 0);
}
`;

/** At which of its looks the ground is: none of this changes but at one zoom, for all of it at once. */
const lookOf = (camera: CameraState, { dpr, cellDev }: View, lined: boolean) => {
  const across = characterMeters(camera);
  const steps = [...Object.values(FITS), ...PLANTS].filter((most) => across <= most).length;
  return [steps, isFar(camera), treesShow(camera), lined, cellDev.w, asciiBox(camera.zoom, dpr)[0]].join(); // prettier-ignore
};

type Drawn = Pick<DrawingFrame, 'box' | 'offset' | 'slots'> & Pick<View, 'camera' | 'dpr' | 'width' | 'height'>; // prettier-ignore
type Kept = Drawn & { picks: WebGLTexture; framebuffer: WebGLFramebuffer; since: number };
type Handover = { look: string; drawn?: Drawn; kept?: Kept | undefined };
const handovers = new WeakMap<Programs, Handover>();

const letGo = (gl: GL, state: Handover) => {
  if (!state.kept) return;
  gl.deleteTexture(state.kept.picks);
  gl.deleteFramebuffer(state.kept.framebuffer);
  state.kept = undefined;
};

/**
 * Before the ground is drawn anew: keeps its characters as they are, where they are about to look
 * different. `still` where nothing may fade, as with reduced motion.
 */
export function keepGround(
  gl: GL,
  programs: Programs,
  view: View,
  lined: boolean,
  time: number,
  still: boolean,
): void {
  const look = lookOf(view.camera, view, lined);
  const state = handovers.get(programs) ?? { look };
  handovers.set(programs, state);
  const { drawn } = state,
    turned = state.look !== look;
  state.look = look;
  if (still) return letGo(gl, state);
  const ground = programs.ascii?.ground;
  if (!turned || !drawn || !ground || !linkHandover(gl, programs)) return;
  if (drawn.width !== view.width || drawn.height !== view.height || drawn.dpr !== view.dpr) return;
  letGo(gl, state);
  const [cols, rows] = drawn.slots;
  const picks = createTexture(gl, gl.RGBA8, gl.RGBA, cols, rows);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picks, 0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ground);
  gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  state.kept = { ...drawn, picks, framebuffer, since: time };
}

export const linkHandover = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-handover', fullscreenVertex, handoverFragment);

/** Whether some of the old ones are still there, so the ground has to be drawn again. */
export const handingOver = (programs: Programs) => !!handovers.get(programs)?.kept;

/** What is left of them, over the ground that has just been drawn. */
export const drawHandover: Drawing = (gl, programs, _targets, frame) => {
  const state = handovers.get(programs);
  if (!state) return;
  const { box, offset, base, slots, time, view } = frame;
  const { camera, dpr, width, height } = view;
  state.drawn = { box, offset, slots, camera, dpr, width, height };
  const { kept } = state;
  if (!kept) return;
  const done = Math.max(
    (time - kept.since) / HANDOVER.seconds,
    Math.abs(camera.zoom - kept.camera.zoom) / HANDOVER.zooms,
  );
  const info = done < 1 && linkHandover(gl, programs);
  if (!info || kept.width !== width || kept.height !== height) return letGo(gl, state);
  const { scale, offset: moved } = morphMapping(kept.camera, camera, { width: width / dpr, height: height / dpr }, dpr); // prettier-ignore
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      u_was: kept.picks,
      u_box: box,
      u_offset: offset,
      u_base: base.map((at) => at & 4095),
      u_wasBox: kept.box,
      u_wasOffset: kept.offset,
      u_scale: scale,
      u_moved: moved,
      u_done: Math.max(0, done),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
