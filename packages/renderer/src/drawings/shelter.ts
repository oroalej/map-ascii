/**
 * Where trees and roofs keep the rain off the ground for a while (life/shelter.ts), and where they keep
 * the sun off it all day (life/moss.ts): a texel for each character, drawn with what casts the shadows
 * (shadows.ts), and each of the two only while the ground has a use for it: from when it starts to rain
 * until it is wet there too, and while streets dry or moss grows. What keeps the rain off is drawn
 * whenever the view moves. The shade lies there for months, so it is drawn some way past the view and
 * holds until the view leaves that. The ground reads both, and what is drawn from how wet that is.
 */
import { createTexture, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { LASTING, mossiness, SHADE } from '../life/moss';
import { rainFall, type RainFall } from '../life/shelter';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import type { RoadLayers } from '../roads';
import { MARGIN, shelterFragment, shelterVertex } from '../shaders/drawings/shelter';
import { drawCasts } from '../shadows';
import type { DrawingFrame } from './frame';

type Held = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  slots: string;
  /** What each channel was last drawn for: the rain's, and the shade's. */
  drawn: (Drawn | undefined)[];
};
type Drawn = {
  tiles: RoadLayers['tiles'];
  year: DrawingFrame['weather']['year'];
  key: string;
  base: readonly number[];
};
/** The lists are made anew as the view moves, mostly with the same tiles in them. */
const sameTiles = (a: RoadLayers['tiles'], b: RoadLayers['tiles']) =>
  a === b || (a.length === b.length && a.every(({ mesh }, i) => mesh === b[i]!.mesh));
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();
/** What the ground was last drawn with, for what is drawn over it. */
const shown = new WeakMap<
  Programs,
  { texture: WebGLTexture; rain: boolean; shade: boolean; moved: readonly number[] }
>();

/** Whether it is still dry under some trees and roofs while it is wet beside them. */
const kept = ({ under = 1, wet = 0, bursts }: DrawingFrame['weather']) =>
  under < 1 && (wet > 0 || !!bursts?.length);
/** Whether it matters what lies in the shade: some of it is drying (shaders/drawings/wet.ts), or green. */
const shades = ({ weather: { rain, front, wet = 0, year }, metersPerPx, box }: DrawingFrame) =>
  // Ahead of a rain's edge the streets still dry.
  (wet > 0 && (!!front || rain < SHADE.rain)) || mossiness(year, metersPerPx * box[0]) > 0;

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
  const size = [slots[0] + 2 * MARGIN[0], slots[1] + 2 * MARGIN[1]] as const;
  let own = held.get(info);
  if (own?.slots !== slots.join()) {
    if (own) gl.deleteTexture(own.texture);
    const framebuffer = own?.framebuffer ?? gl.createFramebuffer();
    const texture = createTexture(gl, gl.RG8, gl.RG, ...size);
    held.set(info, (own = { texture, framebuffer, slots: slots.join(), drawn: [] }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }
  const { texture, framebuffer, drawn } = own;
  const { year } = weather;
  const cast = (channel: 0 | 1, falls: readonly RainFall[]) => {
    const key = [view.camera.zoom, ...box, ...(grid.letters ?? []), ...falls, ...(channel ? [] : [...base, ...offset])].join(); // prettier-ignore
    const was = drawn[channel];
    if (was && was.year === year && was.key === key && sameTiles(was.tiles, layers.tiles))
      if (base.every((at, i) => Math.abs(at - was.base[i]!) <= MARGIN[i]!)) return;
    drawn[channel] = { tiles: layers.tiles, year, key, base };
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, ...size);
    gl.colorMask(channel === 0, channel === 1, false, false);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    // The characters' own grid, from the first of them in the margin: a px of it is one of the canvas.
    const [width, height] = [size[0] * box[0], size[1] * box[1]];
    const [left, top] = [offset[0]! + MARGIN[0] * box[0], offset[1]! + MARGIN[1] * box[1]];
    const from = { ...grid, shiftX: grid.shiftX - left, shiftY: grid.shiftY - top };
    const of = { ...frame, view: { ...view, width, height }, grid: from };
    // Woods are known only as far as the cells go, which is hardly past the view: they give no shade.
    for (const fall of falls) drawCasts(gl, programs, info, targets, of, fall, { woods: !channel });
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
  };
  if (rain) cast(0, [weather.fall ?? rainFall(weather.wind)]);
  if (shade) cast(1, LASTING);
  const from = (shade && drawn[1]?.base) || base;
  shown.set(programs, { texture, rain, shade, moved: base.map((at, i) => at - from[i]!) });
}

/** What `shelterGlsl` asks for; `none` is any texture, for a frame without. */
export function shelterUniforms(programs: Programs, { weather }: DrawingFrame, none: WebGLTexture) {
  const { texture, rain, shade, moved = [0, 0] } = shown.get(programs) ?? {};
  return {
    u_shelter: texture ?? none,
    u_under: rain ? (weather.under ?? 1) : 1,
    u_shaded: !!shade,
    u_moved: moved,
  };
}
