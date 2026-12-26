/** Puts a sheet's characters on the map, over the ground's own (shaders/grounds/). */
import { isFar } from '../characters';
import { grounded, windUniforms, type Drawing } from '../drawings/frame';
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
import type { Sheet } from './sheet';

export type Laid = {
  name: string;
  vertex: string;
  fragment: string;
  /** Up to how much ground a character covers, m, there is any of it. */
  far: number;
  /** Also from where a house or a street is a character (`isFar`): there is nothing in it but the ground. */
  afar?: true;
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
export function sheetsIn<One extends Painted>(sheets: readonly One[], ground: Ground, frame: Parameters<Drawing>[3]): One[] {
  const there = viewOf(ground, frame);
  return sheets.filter(({ box }) => meet(box, there));
} // prettier-ignore

/** Draws those of the sheets that are in view, and says whether there were any and it could. */
export function drawSheets(
  laid: Laid,
  ground: Ground,
  sheets: readonly Painted[],
  ...[gl, programs, targets, frame]: Parameters<Drawing>
): boolean {
  const { view, grid, slots, box, metersPerPx, weather, lighting } = frame;
  if (!programs.roads || (!laid.afar && isFar(view.camera)) || metersPerPx * box[0] > laid.far)
    return false;
  const seen = sheetsIn(sheets, ground, frame);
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
  gl.bindVertexArray(programs.emptyVao);
  // The crops of a farm next to it, a hedge or a hut may stand over its edge by then.
  grounded(gl, frame, () => {
    for (const one of seen) {
      const { uniforms } = one;
      const sheet = (one.sheet ??= one.paint());
      setChangedUniforms(
        info,
        { ...uniforms, u_sheet: textureOf(gl, programs, sheet), u_sheetBox: [...sheet.box] },
        programs.fullUniforms,
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  });
  return true;
}
