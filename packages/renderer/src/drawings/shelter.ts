/**
 * Where trees and roofs keep the rain off the ground for a while (life/shelter.ts), and where they keep
 * the sun off it all day (life/moss.ts): a texel for each character, drawn with what casts the shadows
 * (shadows.ts) when the view moves, and each of the two only while the ground has a use for it: from
 * when it starts to rain until it is wet there too, and while streets dry or moss grows. The ground
 * reads it, and what is drawn from how wet that is.
 */
import { createTexture, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { LASTING, mossiness, SHADE } from '../life/moss';
import { rainFall, type RainFall } from '../life/shelter';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import type { RoadLayers } from '../roads';
import { shelterFragment, shelterVertex } from '../shaders/drawings/shelter';
import { drawCasts } from '../shadows';
import type { DrawingFrame } from './frame';

type Held = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  slots: string;
  /** What each channel was last drawn for: the rain's, and the shade's. */
  drawn: ({ layers: RoadLayers; year: DrawingFrame['weather']['year']; key: string } | undefined)[];
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();
/** What the ground was last drawn with, for what is drawn over it. */
const shown = new WeakMap<Programs, { texture: WebGLTexture; rain: boolean; shade: boolean }>();

/** Whether it is still dry under some trees and roofs while it is wet beside them. */
const kept = ({ under = 1, wet = 0, bursts }: DrawingFrame['weather']) =>
  under < 1 && (wet > 0 || !!bursts?.length);
/** Whether it matters what lies in the shade: some of it is drying (shaders/drawings/wet.ts), or green. */
const shades = ({ weather: { rain, wet = 0, year }, metersPerPx, box }: DrawingFrame) =>
  (wet > 0 && rain < SHADE.rain) || mossiness(year, metersPerPx * box[0]!) > 0;

/** Draws it, if there is any; the picks of what stands still are bound again after it. */
export function castShelter(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): void {
  shown.delete(programs);
  const { weather, slots, box, offset, view, grid, layers, base } = frame;
  const rain = kept(weather),
    shade = shades(frame);
  // Asked for with the first drops, to be there before the streets are wet.
  if (!weather.rain && !rain && !shade) return;
  const info = optionalProgram(gl, programs, 'shelter', shelterVertex, shelterFragment);
  if (!info || (!rain && !shade)) return;
  let own = held.get(info);
  if (own?.slots !== slots.join()) {
    if (own) gl.deleteTexture(own.texture);
    const framebuffer = own?.framebuffer ?? gl.createFramebuffer();
    const texture = createTexture(gl, gl.RG8, gl.RG, ...slots);
    held.set(info, (own = { texture, framebuffer, slots: slots.join(), drawn: [] }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }
  const { texture, framebuffer, drawn } = own;
  const { year } = weather;
  const cast = (channel: 0 | 1, falls: readonly RainFall[]) => {
    const key = [view.camera.zoom, ...base, ...offset, ...box, ...falls].join();
    const was = drawn[channel];
    if (was?.layers === layers && was.year === year && was.key === key) return;
    drawn[channel] = { layers, year, key };
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.colorMask(channel === 0, channel === 1, false, false);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    // The characters' own grid, from the first of them: a px of it is one of the canvas.
    const [width, height] = [slots[0] * box[0]!, slots[1] * box[1]!];
    const from = { ...grid, shiftX: grid.shiftX - offset[0]!, shiftY: grid.shiftY - offset[1]! };
    const of = { ...frame, view: { ...view, width, height }, grid: from };
    for (const fall of falls) drawCasts(gl, programs, info, targets, of, fall);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  };
  if (rain) cast(0, [weather.fall ?? rainFall(weather.wind)]);
  if (shade) cast(1, LASTING);
  shown.set(programs, { texture, rain, shade });
}

/** What `shelterGlsl` asks for; `none` is any texture, for a frame without. */
export function shelterUniforms(programs: Programs, { weather }: DrawingFrame, none: WebGLTexture) {
  const { texture, rain, shade } = shown.get(programs) ?? {};
  return {
    u_shelter: texture ?? none,
    u_under: rain ? (weather.under ?? 1) : 1,
    u_shaded: !!shade,
  };
}
