/** Puts a sheet's characters on the map, over the ground's own (shaders/grounds/). */
import { isFar } from '../characters';
import { grounded, OFF_GROUND, windUniforms, type Drawing } from '../drawings/frame';
import { sunshine } from '../drawings/shade';
import { placeUniforms } from '../drawings/streets';
import { meet, type Box, type Ground, type Spot } from '../fields/land';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import { floodUniforms } from '../life/flood';
import { SKY } from '../life/sky';
import { strawUniforms } from '../life/year';
import { optionalProgram } from '../optional-programs';
import type { Programs } from '../gpu-context';
import type { ProgramInfo } from '../program-info';
import { RIBBON } from '../shaders/grounds/ribbon';
import type { Ribbon } from './ribbon';
import type { Sheet } from './sheet';

export type Laid = {
  name: string;
  vertex: string;
  fragment: string;
  /** Up to how much ground a character covers, m, there is any of it. */
  far: number;
  /** It is only there where streets are lines (`isFar`), and not nearer. */
  distant?: true;
  /** Also from where a house or a street is a character (`isFar`): there is nothing in it but the ground. */
  afar?: true;
  /** It is drawn once all that stands there is, and keeps off that. */
  last?: true;
  uniforms?: Parameters<typeof setChangedUniforms>[1];
  /** Those that go with the program, such as textures of its own. */
  own?: (info: ProgramInfo) => Parameters<typeof setChangedUniforms>[1];
};

/** One of them: what it covers, m, and its sheet, which is painted once it first comes into view. */
export type Painted = {
  box: Box;
  paint: () => Sheet;
  sheet?: Sheet;
  uniforms?: Laid['uniforms'];
};

/** Go with the programs, and so with the context, and each with its sheet: another year has sheets of its own. */
const held = new WeakMap<Programs, WeakMap<Sheet, WebGLTexture>>();
function textureOf(gl: GL, programs: Programs, sheet: Sheet): WebGLTexture {
  let all = held.get(programs);
  if (!all) held.set(programs, (all = new WeakMap<Sheet, WebGLTexture>()));
  let texture = all.get(sheet);
  if (!texture) {
    texture = createTexture(gl, gl.RGBA8, gl.RGBA, sheet.cols, sheet.rows, sheet.texels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    all.set(sheet, texture);
  }
  return texture;
}

/** The sky's meters go round (life/sky.ts): this is where they are round a place, on the ground. */
const unwrapped = (origin: readonly number[], near: Spot) =>
  near.map((at, axis) => origin[axis]! + SKY.wrap * Math.round((at - origin[axis]!) / SKY.wrap)) as [number, number]; // prettier-ignore

/** The ground in view, m. */
export function viewOf(
  ground: Ground,
  { view, slots, box, metersPerPx }: Parameters<Drawing>[3],
): Box {
  const [x, y] = ground.meters([view.camera.lng, view.camera.lat]);
  const [w, h] = [slots[0] * box[0] * metersPerPx * 0.6, slots[1] * box[1] * metersPerPx * 0.6];
  return [x - w, y - h, x + w, y + h];
}

/** Those that are in view. */
export function seenOf<One extends { box: Box }>(all: readonly One[], ground: Ground, frame: Parameters<Drawing>[3]): One[] {
  const there = viewOf(ground, frame);
  return all.filter(({ box }) => meet(box, there));
} // prettier-ignore

/** Not over anything that stands there, trees and all. */
const offGround: typeof grounded = (gl, _, draw) => {
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  draw();
  gl.disable(gl.STENCIL_TEST);
};

/**
 * Draws those of them that are in view, with all that their shaders ask for, and says whether there were
 * any and it could: `one` draws a single one, once its own uniforms are set.
 */
function drawSeen<One extends { box: Box; uniforms?: Laid['uniforms'] }>(
  laid: Laid,
  ground: Ground,
  all: readonly One[],
  one: (info: ProgramInfo, one: One) => { uniforms?: Laid['uniforms']; draw: () => void },
  ...[gl, programs, targets, frame]: Parameters<Drawing>
): boolean {
  const { view, grid, slots, box, metersPerPx, weather, lighting } = frame;
  const far = isFar(view.camera);
  if (
    !programs.roads ||
    (laid.distant ? !far : far && !laid.afar) ||
    metersPerPx * box[0] > laid.far
  )
    return false;
  const seen = seenOf(all, ground, frame);
  if (!seen.length) return false;
  const info = optionalProgram(gl, programs, laid.name, laid.vertex, laid.fragment);
  if (!info) return false;
  const [x, y] = ground.meters([view.camera.lng, view.camera.lat]);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...floodUniforms(weather.flood),
      ...windUniforms(frame),
      ...strawUniforms(weather.year),
      ...laid.uniforms,
      ...laid.own?.(info),
      u_shade: targets.shadeTex,
      u_sunny: sunshine(frame),
      u_slots: slots,
      u_shift: [grid.shiftX, grid.shiftY],
      u_ground: unwrapped(lighting.u_meterOrigin, [x, y]),
    },
    programs.fullUniforms,
  );
  // The crops of a farm next to it, a hedge or a hut may stand over its edge by then.
  (laid.last ? offGround : grounded)(gl, frame, () => {
    for (const each of seen) {
      const { uniforms, draw } = one(info, each);
      setChangedUniforms(info, { ...each.uniforms, ...uniforms }, programs.fullUniforms);
      draw();
    }
  });
  return true;
}

/** Draws those of the sheets that are in view, and says whether there were any and it could. */
export function drawSheets(
  laid: Laid,
  ground: Ground,
  sheets: readonly Painted[],
  ...given: Parameters<Drawing>
): boolean {
  const [gl, programs] = given;
  return drawSeen(
    laid,
    ground,
    sheets,
    (info, one) => {
      const sheet = (one.sheet ??= one.paint());
      return {
        uniforms: { u_sheet: textureOf(gl, programs, sheet), u_sheetBox: [...sheet.box] },
        draw: () => {
          gl.bindVertexArray(programs.emptyVao);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        },
      };
    },
    ...given,
  );
}

/** Goes with the program, as the sheets' textures do. */
const strips = new WeakMap<ProgramInfo, WeakMap<Ribbon, WebGLVertexArrayObject>>();
function stripOf(gl: GL, info: ProgramInfo, ribbon: Ribbon): WebGLVertexArrayObject {
  let all = strips.get(info);
  if (!all) strips.set(info, (all = new WeakMap()));
  let strip = all.get(ribbon);
  if (!strip) {
    strip = gl.createVertexArray();
    gl.bindVertexArray(strip);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, ribbon.corners, gl.STATIC_DRAW);
    for (const [i, at] of [RIBBON.at, RIBBON.way, RIBBON.room].entries()) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 24, 8 * i);
    }
    all.set(ribbon, strip);
  }
  return strip;
}

/** The same for what is laid along roads. */
export function drawRibbons(
  laid: Laid,
  ground: Ground,
  ribbons: readonly { box: Box; ribbon: Ribbon; uniforms: Laid['uniforms'] }[],
  ...given: Parameters<Drawing>
): void {
  const [gl] = given;
  drawSeen(
    laid,
    ground,
    ribbons,
    (info, { ribbon }) => ({
      draw: () => {
        gl.bindVertexArray(stripOf(gl, info, ribbon));
        gl.drawArrays(gl.TRIANGLES, 0, ribbon.corners.length / 6);
      },
    }),
    ...given,
  );
}
