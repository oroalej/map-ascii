/**
 * What whoever moves or is parked shades: each casts what is drawn of them (drawings/agents.ts), as
 * far away from the sun as they are tall, into a small target with a texel a character. The ground's
 * characters there are then drawn in the shade (drawings/clouds.ts), and so are those round their feet
 * and wheels, which would else be cleared.
 */
import type { CameraState } from '@atlas/shared';
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { closedSky } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import type { Weather } from '../passes';
import type { ProgramInfo } from '../program-info';
import { DRAWN } from '../shaders/drawings/lamp-shadows';
import { FROM, shadeFragment, shadeVertex } from '../shaders/drawings/shade';
import { FALL, shadowFall } from '../sunlight';
import { coverUniforms } from './cover';
import { drawingUniforms, type DrawingFrame } from './frame';

export const SHADE = {
  /** The shadow of someone's height in m is never shorter than this much of it: seen at noon too. */
  least: 0.35,
  /** From where a shadow is a character or two, to where it would be a speck: m a character. */
  far: [2.6, 4.2],
  /** From where to where in the dawn's fog they fade, and what is left of them there. */
  fog: [0.1, 0.6],
  soft: 0.3,
} as const;

/** In place of a caster's flags: its shadow only dims the ground, whose characters stay. */
export const DIMS = -1;
/**
 * Numbers a caster: its middle, how far it reaches along and across, from how high to how high, and
 * its flags if a crown or a roof over its middle hides all of it (shaders/drawings/agents.ts `Flag`),
 * or `DIMS`.
 */
const PARTS = [2, 4, 3] as const;
export const STRIDE = 9;
let list = new Float32Array(256 * STRIDE);
let count = 0;
/** Which of the instances each of them is, or -1. */
let owners = new Int32Array(256);
/** What they shade in this frame, once it is drawn. */
let cast: WebGLTexture | undefined;
export const casters = {
  clear: () => {
    count = 0;
    cast = nightly.cast = nightly.kept = nightly.lost = undefined;
  },
  /**
   * `one` of the instances, or -1: where its middle is and how far it reaches from there, along and
   * across, in characters from the first one of the screen; and from how high to how high it is, m.
   */
  add(
    one: number,
    flags: number,
    x: number,
    y: number,
    alongX: number,
    alongY: number,
    acrossX: number,
    acrossY: number,
    from: number,
    to: number,
  ) {
    if (count === owners.length) {
      const [shorter, less] = [list, owners];
      (list = new Float32Array(shorter.length * 2)).set(shorter);
      (owners = new Int32Array(less.length * 2)).set(less);
    }
    owners[count] = one;
    let at = count++ * STRIDE;
    list[at++] = x;
    list[at++] = y;
    list[at++] = alongX;
    list[at++] = alongY;
    list[at++] = acrossX;
    list[at++] = acrossY;
    list[at++] = from;
    list[at++] = to;
    list[at] = flags;
  },
  /** Moves what one of the instances casts along with it, in characters. */
  shift(one: number, x: number, y: number) {
    for (let i = 0; i < count; i++) {
      if (owners[i] !== one) continue;
      list[i * STRIDE]! += x;
      list[i * STRIDE + 1]! += y;
    }
  },
  /** Leaves out what those cast who are not to be seen. */
  drop(gone: ReadonlySet<number>) {
    if (!gone.size) return;
    let kept = 0;
    for (let i = 0; i < count; i++) {
      if (gone.has(owners[i]!)) continue;
      list.copyWithin(kept * STRIDE, i * STRIDE, (i + 1) * STRIDE);
      owners[kept++] = owners[i]!;
    }
    count = kept;
  },
  /** What there is, `STRIDE` numbers each. */
  now: () => ({ list, count }),
  /** The same, for the tests. */
  all: () => Array.from({ length: count }, (_, i) => [...list.subarray(i * STRIDE, (i + 1) * STRIDE)]), // prettier-ignore
};

/** From what altitude of the sun, degrees, to where it is all there: the golden hour (gold.ts) has its own light. */
const UP = [6, 20] as const;

/** How much sun there is on the ground, 0-1: none under a closed sky, in the rain or in the legend's focus. */
export function sunshine({
  sun,
  weather,
  focused,
}: Pick<DrawingFrame, 'sun' | 'weather' | 'focused'>): number {
  if (focused || !sun) return 0;
  const dry = 1 - Math.min(1, 2 * (weather.gloom ?? weather.rain));
  const open = 1 - closedSky(weather.cloudCover ?? 0);
  return ramp(sun.altitude, UP) * open * dry * (1 - (weather.shaded ?? 0)) * throughFog(weather);
}

/** What the dawn's fog leaves of a shadow, 0-1: they come out as it lifts. */
export const throughFog = ({ fog = 0 }: Pick<Weather, 'fog'>): number =>
  1 - ramp(fog, SHADE.fog) * (1 - SHADE.soft);

/** How dark a shadow is now, 0-1: as the sun stands and shines, and none where they would be specks. */
export function sunShade(
  camera: CameraState,
  { sun, daylight, focused, weather, shown }: Pick<DrawingFrame, 'sun' | 'daylight' | 'focused' | 'weather' | 'shown'>, // prettier-ignore
): number {
  if (focused || !sun) return 0;
  const open = 1 - closedSky(weather.cloudCover ?? 0);
  const near = 1 - ramp(characterMeters(camera), SHADE.far);
  return ramp(sun.altitude, (shown ? FALL.leaning : FALL).low) * daylight * near * open * (1 - (weather.shaded ?? 0)) * throughFog(weather) * (1 - 0.7 * Math.min(1, weather.gloom ?? weather.rain)); // prettier-ignore
}

/** What the lights of the night shade in this frame (lamp-shadows.ts), once that is drawn. */
export const nightly: Partial<Record<'cast' | 'kept' | 'lost', WebGLTexture | undefined>> = {};
/** So much plainer a shadow by night counts for those: from where its characters are its own (lamp-shadows.ts). */
const BY_NIGHT = FROM / DRAWN.from;

/** What `feetGlsl` asks for; `none` is any texture, for a frame without shadows. */
export const feetUniforms = (frame: DrawingFrame, none: WebGLTexture) => ({
  u_shade: cast ?? nightly.cast ?? none,
  u_shaded: cast ? sunShade(frame.view.camera, frame) : nightly.cast ? BY_NIGHT : 0,
});

type Target = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  slots: string;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

/** Their program, once it has linked. */
export const linkShade = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'shade', shadeVertex, shadeFragment);

/** Draws what the casters shade; undefined without any, or without a sun. Leaves the picks bound. */
export function castShade(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): WebGLTexture | undefined {
  const { sun, box, slots, metersPerPx, framebuffer } = frame;
  const [east, south, ratio] = shadowFall(sun, !!frame.shown);
  if (!count || !ratio) return undefined;
  const info = linkShade(gl, programs);
  if (!info) return undefined;
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let at = 0;
    PARTS.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at * 4);
      at += size;
    });
    held.set(info, (target = { texture: {}, framebuffer: gl.createFramebuffer(), slots: '', vao, buffer })); // prettier-ignore
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  if (target.slots !== slots.join()) {
    if (target.slots) gl.deleteTexture(target.texture);
    target.slots = slots.join();
    target.texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
  }
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(info.program);
  const far = Math.max(ratio, SHADE.least) / metersPerPx;
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...coverUniforms(targets, frame),
      u_slots: slots,
      u_fall: [(east * far) / box[0], (south * far) / box[1]],
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  return (cast = target.texture);
}
