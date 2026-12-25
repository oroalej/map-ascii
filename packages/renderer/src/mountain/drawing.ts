/** Puts the clouds of a mountain on the map (shader.ts), over whoever and whatever is there. */
import type { Relief } from '@atlas/shared';
import { characterMeters, ramp } from '../characters';
import { drawingUniforms, type DrawingFrame } from '../drawings/frame';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { View } from '../grid';
import { dropsOf } from '../life/drops';
import { trailUniforms, type TrailPoint } from '../life/mist';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { dropUniforms } from '../shaders/ascii';
import { fullscreenVertex } from '../shaders/fullscreen';
import type { Billows } from './billows';
import { spanOf } from './ground';
import type { CloudLight } from './light';
import { rainFoot, type Pour } from './rain';
import { billowFragment, Layer, SHEETS, type CloudLayer } from './shader';

/**
 * How much ground a character covers, m, while one comes down through them: all of them from the
 * second, and from the first on only their shadows and some wisps, or they would hide the streets,
 * trails and whoever walks there.
 */
export const THROUGH = [1.8, 4.2] as const;
export const leftAt = (camera: View['camera']) => ramp(characterMeters(camera), THROUGH);

/** A texture that is read smoothly between its texels. */
export function smoothTexture(gl: GL, ...of: Smooth): WebGLTexture {
  gl.activeTexture(gl.TEXTURE0);
  const texture = createTexture(gl, ...of);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
}
type Smooth = [format: number, layout: number, cols: number, rows: number, data: Uint8Array];

/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, { texture: WebGLTexture; of: Relief }>();
export function reliefTexture(gl: GL, info: ProgramInfo, relief: Relief): WebGLTexture {
  const known = held.get(info);
  if (known?.of === relief) return known.texture;
  if (known) gl.deleteTexture(known.texture);
  const { cols, rows, heights } = relief;
  const texture = smoothTexture(gl, gl.R8, gl.RED, cols, rows, Uint8Array.from(heights));
  held.set(info, { texture, of: relief });
  return texture;
}

/** Where the relief lies on the canvas, whose px are as many m everywhere in so small a view. */
export function lies(relief: Pick<Relief, 'bounds'>, { view, grid, placement }: DrawingFrame) {
  const [west, south, east, north] = relief.bounds;
  const px = (lng: number, lat: number) => {
    const [col, row] = placement.toCell(lng, lat);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  const from = px(west, north),
    to = px(east, south),
    span = spanOf(relief);
  return {
    u_corner: from,
    u_span: span,
    u_metersPerPx: [span[0] / (to[0] - from[0]), span[1] / (to[1] - from[1])],
  };
}

export type CloudFrame = {
  relief: Relief;
  billows: Billows;
  trail: readonly TrailPoint[];
  light: CloudLight;
  pour: Pour;
};

/** One of `Layer`, into the picks that are bound. */
export function drawBillows(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { relief, billows, trail, light, pour }: CloudFrame,
  layer: CloudLayer,
): void {
  const near = leftAt(frame.view.camera);
  const none = {
    [Layer.shadow]: light.dark <= 0,
    [Layer.wisps]: near >= 1,
    [Layer.tops]: near <= 0,
    // Close up it is the map's own rain, on the streets and on whoever is out (index.ts).
    [Layer.rain]: near <= 0 || pour.rain <= 0,
  };
  if (none[layer]) return;
  const info = optionalProgram(gl, programs, 'ascii-billows', fullscreenVertex, billowFragment);
  if (!info) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(relief, frame),
      ...trailUniforms(trail),
      u_layer: layer,
      u_relief: reliefTexture(gl, info, relief),
      u_top: relief.unit * 255,
      u_share: billows.share,
      u_foot: billows.base,
      u_drift: billows.drift,
      u_turns: billows.turns,
      u_characters: characterMeters(frame.view.camera),
      u_near: near,
      u_sunward: light.sunward,
      u_cast: light.cast,
      // Down among them the light comes from all around.
      u_dark: light.dark * (0.5 + 0.5 * near),
      u_lit: light.lit,
      u_dim: light.dim,
      u_pour: pour.rain,
      u_rainFoot: rainFoot(pour.rain),
      // As a downpour in the city, only that it says by itself where there is more of it.
      ...dropUniforms(dropsOf('downpour', 1, frame.weather.wind ?? null)),
      u_dense: [0, SHEETS.dense],
      u_sheets: [0, 0, 0, 0],
      u_time: frame.time,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  const shades = layer === Layer.shadow;
  if (shades) {
    // Only the colors: a character in the shade stays what it is.
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (shades) gl.disable(gl.BLEND);
}
