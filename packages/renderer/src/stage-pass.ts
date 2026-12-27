/**
 * Lays a stage of characters (scenes/stage.ts), worked out on the CPU, over the map's own: first the
 * light and the dark that fall on what is there, then the characters, in the same picks (drawings.ts).
 * The timeline's scenes (scenes.ts) and today's events (festive.ts) are both drawn with it.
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
import { On, type Stage, type StageView } from './scenes/stage';
import { fullscreenVertex } from './shaders/fullscreen';
import { Pass, sceneFragment } from './shaders/scenes';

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
/** Each stage's; they go with the program, and so with the context. */
const sheets = new WeakMap<ProgramInfo, Map<Stage, Sheets>>();

const link = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'scenes', fullscreenVertex, sceneFragment);
/** Whether a stage can be drawn yet: until then no clock on it runs. */
export const stageReady = (gl: GL, programs: Programs) => !!link(gl, programs);

/** Whether whoever moves goes between the map's characters by now (drawings/glide.ts). */
export const glidesIn = (programs: Programs) => !!programs.optional?.get('glide')?.info;

/** The light that a stage was last laid with, a texel a character, if it was in a picture as large as this. */
export const lightOf = (programs: Programs, stage: Stage, slots: readonly [number, number]) => {
  const info = programs.optional?.get('scenes')?.info;
  const sheet = info && sheets.get(info)?.get(stage);
  return sheet?.size === slots.join() ? sheet.light : undefined;
};

/** The characters of a frame, for a stage to open on. */
export function stageView({
  placement,
  grid,
  view,
  box,
  offset,
  slots,
  base,
  metersPerPx,
  tilt,
  shown,
}: DrawingFrame): StageView {
  const project: StageView['project'] = (lng, lat) => {
    const [col, row] = placement.toCell(lng, lat);
    return [
      (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0],
      (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1],
    ];
  };
  // So near each other as on a screen that people can be told on, places go by as evenly as characters.
  const { lng: lng0, lat: lat0 } = view.camera;
  const [col0, row0] = project(lng0, lat0),
    [col1, row1] = project(lng0 + 1e-3, lat0 + 1e-3);
  return {
    // Until it is known what each character shows, nothing leans (drawings/tilt.ts).
    tilt: shown &&
      tilt && {
        each: tilt.each,
        middle: [
          (tilt.middle[0] + offset[0]!) * metersPerPx,
          (tilt.middle[1] + offset[1]!) * metersPerPx,
        ],
      },
    cols: slots[0],
    rows: slots[1],
    wide: box[0] * metersPerPx,
    tall: box[1] * metersPerPx,
    base: base as readonly [number, number],
    project,
    lngLat: (col, row) => [
      lng0 + ((col - col0) / (col1 - col0)) * 1e-3,
      lat0 + ((row - row0) / (row1 - row0)) * 1e-3,
    ],
  };
}

/**
 * Draws a stage into the picks, which are bound: over everything but the trees, and what is in the
 * air over those too. `same`: nothing on it has changed since it was last laid. `ground`: it is part of
 * the still map, which has the light and the shadows of clouds put on it afterwards (gatherings/).
 */
export function layStage(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  stage: Stage,
  { same = false, ground = false }: { same?: boolean; ground?: boolean } = {},
): void {
  const info = link(gl, programs);
  if (!info) return;
  const { slots } = frame;
  let laid = sheets.get(info);
  if (!laid) sheets.set(info, (laid = new Map<Stage, Sheets>()));
  const size = slots.join();
  let sheet = laid.get(stage);
  const fresh = sheet?.size !== size;
  if (fresh) {
    for (const texture of sheet ? [sheet.marks, sheet.rules, sheet.hearts, sheet.light] : [])
      gl.deleteTexture(texture);
    sheet = {
      size,
      marks: createTexture(gl, gl.RGBA8, gl.RGBA, ...slots),
      rules: createTexture(gl, gl.R8, gl.RED, ...slots),
      hearts: createTexture(gl, gl.RG8, gl.RG, ...slots),
      light: createTexture(gl, gl.RGBA8, gl.RGBA, ...slots),
    };
    laid.set(stage, sheet);
  }
  const { marks, rules, hearts, light } = sheet!;
  if (fresh || !same) {
    const fill = (texture: WebGLTexture, format: number, data: ArrayBufferView) => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...slots, format, gl.UNSIGNED_BYTE, data);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    fill(marks, gl.RGBA, stage.marks);
    fill(rules, gl.RED, stage.rules);
    fill(hearts, gl.RG, stage.hearts);
    // Clamped while it is added up; the GPU takes plain bytes.
    fill(light, gl.RGBA, new Uint8Array(stage.light.buffer));
  }

  gl.useProgram(info.program);
  gl.bindVertexArray(programs.emptyVao);
  const draw = (pass: number) => {
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        ...cloudUniforms(frame),
        ...tiltUniforms(targets, frame),
        ...(ground && { u_cloudDepth: 0 }),
        u_marks: marks,
        u_rules: rules,
        u_hearts: hearts,
        u_crowns: targets.sub.classTex,
        u_subAttr: (frame.crowned ? targets.sub : targets.subBase).attrTex,
        u_light: light,
        u_pass: pass,
        u_grounds: grounds,
        u_daylight: frame.daylight,
      },
      programs.fullUniforms,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  if (!frame.focused && !ground) {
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
