/**
 * Where trees and roofs keep the rain off the ground for a while (life/shelter.ts): a texel for each
 * character, drawn with what casts the shadows (shadows.ts) when it starts to rain or the view moves,
 * and gone once it is wet there too. The ground reads it, and what is drawn from how wet that is.
 */
import { createTexture, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { rainFall } from '../life/shelter';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import type { RoadLayers } from '../roads';
import { shelterFragment } from '../shaders/drawings/shelter';
import { castVertex } from '../shaders/shadows';
import { drawCasts } from '../shadows';
import type { DrawingFrame } from './frame';

type Held = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  slots: string;
  drawn?: { layers: RoadLayers; year: DrawingFrame['weather']['year']; key: string };
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();
/** What the frame's ground was drawn with, for what is drawn over it. */
let now: WebGLTexture | undefined;

/** Whether it is still dry under some trees and roofs while it is wet beside them. */
const kept = ({ under = 1, wet = 0, bursts }: DrawingFrame['weather']) =>
  under < 1 && (wet > 0 || !!bursts?.length);

/** Draws it, if there is any; the picks of what stands still are bound again after it. */
export function castShelter(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): void {
  now = undefined;
  const { weather, slots, box, offset, view, grid, layers, base } = frame;
  if (!kept(weather)) return;
  const info = optionalProgram(gl, programs, 'shelter', castVertex, shelterFragment);
  if (!info) return;
  let own = held.get(info);
  if (own?.slots !== slots.join()) {
    if (own) gl.deleteTexture(own.texture);
    const framebuffer = own?.framebuffer ?? gl.createFramebuffer();
    const texture = createTexture(gl, gl.R8, gl.RED, ...slots);
    held.set(info, (own = { texture, framebuffer, slots: slots.join() }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }
  const fall = weather.fall ?? rainFall(weather.wind);
  const key = [view.camera.zoom, ...base, ...offset, ...box, ...fall].join();
  const { year } = weather;
  const { drawn } = own;
  if (drawn?.layers !== layers || drawn.year !== year || drawn.key !== key) {
    own.drawn = { layers, year, key };
    gl.bindFramebuffer(gl.FRAMEBUFFER, own.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    // The characters' own grid, from the first of them: a px of it is one of the canvas.
    const [width, height] = [slots[0] * box[0], slots[1] * box[1]];
    const from = { ...grid, shiftX: grid.shiftX - offset[0]!, shiftY: grid.shiftY - offset[1]! };
    drawCasts(gl, programs, info, targets, { ...frame, view: { ...view, width, height }, grid: from }, fall); // prettier-ignore
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  }
  now = own.texture;
}

/** What `shelterGlsl` asks for; `none` is any texture, for a frame without. */
export const shelterUniforms = ({ weather }: DrawingFrame, none: WebGLTexture) => ({
  u_shelter: now ?? none,
  u_under: now ? (weather.under ?? 1) : 1,
});
