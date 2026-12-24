/**
 * The scenes of the timeline (SPEC.md §7): what happened at a moment, played on the map in
 * characters while its story is open. `scenes/` works out the characters of a picture on the CPU,
 * and this lays them over the map's, in the same picks (drawings.ts). An old year's everyday life is
 * played the same way. Loaded when something is first to play.
 */
import { Stuff, STUFFS } from './characters';
import { classId, MAX_CLASSES } from './classes';
import { cloudUniforms } from './drawings/clouds';
import { drawingUniforms, Marked, type DrawingFrame } from './drawings/frame';
import { tiltUniforms } from './drawings/tilt';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs } from './gpu-context';
import { optionalProgram } from './optional-programs';
import type { ProgramInfo } from './program-info';
import type { Playing } from './playbill';
import { play, playLife } from './scenes/play';
import { On, Stage, type StageView } from './scenes/stage';
import { fullscreenVertex } from './shaders/fullscreen';
import { Pass, sceneFragment } from './shaders/scenes';

export { shakeOf, windOf } from './scenes/play';

const grounds = new Int32Array(MAX_CLASSES).fill(On.land);
for (const [name, stuff] of Object.entries(STUFFS))
  if (stuff === Stuff.roof) grounds[classId(name)] = On.roofs;
  else if (stuff === Stuff.water) grounds[classId(name)] = On.water;

type Sheets = {
  size: string;
  marks: WebGLTexture;
  rules: WebGLTexture;
  hearts: WebGLTexture;
  light: WebGLTexture;
};
/** Goes with the program, and so with the context. */
const sheets = new WeakMap<ProgramInfo, Sheets>();
const stage = new Stage();

const link = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'scenes', fullscreenVertex, sceneFragment);
/** Whether a scene can be drawn yet: its clock waits for that. */
export const sceneReady = (gl: GL, programs: Programs) => !!link(gl, programs);

/** Draws what plays into the picks, which are bound: over everything but the trees, and what is in the air over those too. */
export function drawScene(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { of, time, everyday }: Playing,
  still: boolean,
): void {
  const info = link(gl, programs);
  if (!info) return;
  const { placement, grid, view, box, offset, slots, base, metersPerPx } = frame;
  const shown: StageView = {
    cols: slots[0],
    rows: slots[1],
    wide: box[0] * metersPerPx,
    tall: box[1] * metersPerPx,
    base: base as readonly [number, number],
    project: (lng, lat) => {
      const [col, row] = placement.toCell(lng, lat);
      return [
        (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0],
        (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1],
      ];
    },
  };
  if (!everyday) play(stage, shown, of, time, still);
  // Nobody about: nothing for the GPU to do.
  else if (!playLife(stage, shown, of, time, still)) return;
  const size = slots.join();
  let sheet = sheets.get(info);
  if (sheet?.size !== size) {
    for (const texture of sheet ? [sheet.marks, sheet.rules, sheet.hearts, sheet.light] : [])
      gl.deleteTexture(texture);
    sheet = {
      size,
      marks: createTexture(gl, gl.RGBA8, gl.RGBA, ...slots),
      rules: createTexture(gl, gl.R8, gl.RED, ...slots),
      hearts: createTexture(gl, gl.RG8, gl.RG, ...slots),
      light: createTexture(gl, gl.RGBA8, gl.RGBA, ...slots),
    };
    sheets.set(info, sheet);
  }
  const fill = (texture: WebGLTexture, format: number, data: ArrayBufferView) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...slots, format, gl.UNSIGNED_BYTE, data);
  };
  gl.activeTexture(gl.TEXTURE0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  fill(sheet.marks, gl.RGBA, stage.marks);
  fill(sheet.rules, gl.RED, stage.rules);
  fill(sheet.hearts, gl.RG, stage.hearts);
  // Clamped while it is added up; the GPU takes plain bytes.
  fill(sheet.light, gl.RGBA, new Uint8Array(stage.light.buffer));

  gl.useProgram(info.program);
  gl.bindVertexArray(programs.emptyVao);
  const draw = (pass: number) => {
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        ...cloudUniforms(frame),
        ...tiltUniforms(targets, frame),
        u_marks: sheet.marks,
        u_rules: sheet.rules,
        u_hearts: sheet.hearts,
        u_crowns: targets.sub.classTex,
        u_light: sheet.light,
        u_pass: pass,
        u_grounds: grounds,
        u_daylight: frame.daylight,
      },
      programs.fullUniforms,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  if (!frame.focused) {
    gl.enable(gl.BLEND);
    // The picks' alpha is which character it is, and stays.
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
    draw(Pass.light);
    gl.disable(gl.BLEND);
  }
  // What stands on the ground keeps off the trees' characters (drawings.ts `drawGround`).
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  draw(Pass.under);
  gl.disable(gl.STENCIL_TEST);
  draw(Pass.over);
}
