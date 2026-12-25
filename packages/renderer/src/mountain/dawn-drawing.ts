/** Puts the mountain's morning shadow and the fog of its valleys on the map, over what stands still. */
import type { Relief } from '@atlas/shared';
import { characterMeters, ramp, Stuff, STUFFS } from '../characters';
import { classId, MAX_CLASSES } from '../classes';
import { drawingUniforms, type DrawingFrame } from '../drawings/frame';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { fogLight } from '../life/fog-light';
import { mistInk, trailUniforms, type TrailPoint } from '../life/mist';
import { lerp } from '../math';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lies, reliefTexture, smoothTexture } from './drawing';
import type { MountainShadow } from './horizon';
import { mountainShadeFragment } from './shadow-shader';
import type { ValleyField, ValleyFlow } from './valley-fog';
import { valleyFragment } from './valley-shader';

/** How much ground a character covers, m: from the drawings' gold (drawings/gold.ts `FAR`) to this one's. */
const WARM = [3.4, 6.4] as const;
/** From close up, where the shadow leaves more to read, to afar. */
const NEAR = [1, 4] as const;
/** While the fields' own fog gives way to this one's (life/mist.ts `fogFrom`). */
const PLAIN = [9, 14] as const;
/** From where one looks down on the fog to where one is in it. */
const CLOSE = [6, 1.6] as const;
/** The first sun has its color until it stands so high, degrees. */
const GOLDEN = [7, 15] as const;
/** The fog in the light of a sun that is no longer gold. */
const DAY_FOG = [1, 0.96, 0.92] as const;

/** Goes with the context, as its programs do: one for the shadow and the fog, told anew as the sun moves. */
const shades = new WeakMap<Programs, { texture: WebGLTexture; of: MountainShadow; version: number }>(); // prettier-ignore
function overTexture(gl: GL, programs: Programs, { cols, rows }: Relief, shadow: MountainShadow) {
  const { over, version } = shadow;
  const known = shades.get(programs);
  if (known?.of === shadow) {
    if (known.version === version) return known.texture;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, known.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RED, gl.UNSIGNED_BYTE, over);
    known.version = version;
    return known.texture;
  }
  if (known) gl.deleteTexture(known.texture);
  const texture = smoothTexture(gl, gl.R8, gl.RED, cols, rows, over);
  shades.set(programs, { texture, of: shadow, version });
  return texture;
}
/** What `overGlsl` asks for but `u_span`. */
export const overUniforms = (
  gl: GL,
  programs: Programs,
  relief: Relief,
  shadow: MountainShadow,
) => ({
  u_over: overTexture(gl, programs, relief, shadow),
  u_shade: shadow.strength,
});
const fields = new WeakMap<ProgramInfo, { texture: WebGLTexture; of: ValleyField }>();
function valleyTexture(gl: GL, info: ProgramInfo, field: ValleyField) {
  const known = fields.get(info);
  if (known?.of === field) return known.texture;
  if (known) gl.deleteTexture(known.texture);
  const texture = smoothTexture(gl, gl.RGBA8, gl.RGBA, field.cols, field.rows, field.data);
  fields.set(info, { texture, of: field });
  return texture;
}

export function drawShadow(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  relief: Relief,
  shadow: MountainShadow,
  /** Whether any of the land in view is in it (horizon.ts `fallsIn`). */
  falls: boolean,
): void {
  const { strength } = shadow;
  const wide = characterMeters(frame.view.camera);
  const warm = strength * ramp(wide, WARM) * (1 - ramp(shadow.sun, GOLDEN));
  if (strength <= 0 || !(falls || warm > 0)) return;
  const info = optionalProgram(gl, programs, 'ascii-mountain-shadow', fullscreenVertex, mountainShadeFragment); // prettier-ignore
  if (!info) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(relief, frame),
      ...overUniforms(gl, programs, relief, shadow),
      u_warm: warm,
      u_near: ramp(wide, NEAR),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // Only the colors, and up to twice as bright: a character stays what it is.
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.BLEND);
}

const open = new Int32Array(MAX_CLASSES);
for (const [name, stuff] of Object.entries(STUFFS))
  open[classId(name)] =
    stuff === Stuff.roof ? 2 : stuff === Stuff.road || stuff === Stuff.lane ? 3
    : stuff === Stuff.crop || stuff === Stuff.grass || stuff === Stuff.water || stuff === Stuff.bed ? 1 : 0; // prettier-ignore

/** How the plain's fog lies from afar, 0–1. */
export const plainFrom = (meters: number) => ramp(meters, PLAIN);

export type ValleyFrame = {
  relief: Relief;
  field: ValleyField;
  flow: ValleyFlow;
  shadow: MountainShadow;
  trail: readonly TrailPoint[];
  /** Whether any valley may be in view (valley-fog.ts `nearValleys`). */
  near: boolean;
};
export function drawValleyFog(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { relief, field, flow, shadow, trail, near }: ValleyFrame,
): void {
  const wide = characterMeters(frame.view.camera),
    afar = plainFrom(wide);
  if (flow.pool * afar <= 0 && (flow.amount <= 0 || !near)) return;
  const info = optionalProgram(gl, programs, 'ascii-valley-fog', fullscreenVertex, valleyFragment);
  if (!info) return;
  const { color, lit, sky } = fogLight(frame);
  const night = 1 + 0.25 * frame.moon * (1 - frame.daylight);
  const ink = mistInk(frame.daylight).map((part, i) => lerp(part * night, color[i]!, sky));
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(relief, frame),
      ...trailUniforms(trail),
      u_relief: reliefTexture(gl, info, relief),
      u_top: relief.unit * 255,
      u_valleys: valleyTexture(gl, info, field),
      ...overUniforms(gl, programs, relief, shadow),
      u_characters: wide,
      u_amount: flow.amount,
      u_front: flow.front,
      u_pool: flow.pool,
      u_burnt: flow.burnt,
      u_afar: afar,
      u_close: ramp(-wide, [-CLOSE[0], -CLOSE[1]]),
      u_creep: frame.weather.fogOffset ?? [0, 0],
      u_time: frame.time,
      u_ink: ink,
      u_sunlit: DAY_FOG.map((part, i) => lerp(part, color[i]!, lit)),
      u_open: open,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
