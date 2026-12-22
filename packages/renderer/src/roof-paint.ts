/**
 * The roofs' CPU side (shaders/roof-paint.ts): the pass. Part of the surfaces' module (surfaces.ts),
 * so it is outside the startup download; until its program links, the cells draw the roofs.
 */
import { bindFrame } from './scene';
import { classId, MAX_CLASSES, roofClasses } from './classes';
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { GlyphTables } from './glyphs/select';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';
import { optionalProgram } from './optional-programs';
import type { FrameLighting } from './passes';
import { fullscreenVertex } from './shaders/fullscreen';
import { roofPaintFragment } from './shaders/roof-paint';
import type { ThemeUniforms } from './theme-uniforms';

export type RoofFrame = {
  view: View;
  grid: Grid;
  moon: number;
  lighting: FrameLighting;
  onDark: boolean;
  /** 0–1: how far the layer has come in, dimmed by rain. */
  strength: number;
  sunDir: readonly [number, number];
};

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Which classes have roofs. */
const ROOFED = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  Number(roofClasses.some((name) => id === classId(name))),
);

/** Paint the roofs over the cells. Leaves blending off, as the passes expect. */
export function roofPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  colors: ThemeUniforms,
  tables: Pick<GlyphTables, 'colors'>,
  frame: RoofFrame,
): void {
  const program = optionalProgram(gl, programs, 'roofs', fullscreenVertex, roofPaintFragment);
  if (!program) return;
  const { view, grid, lighting } = frame;
  bindFrame(gl, view);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...lighting,
      u_glyphs: targets.glyphTex,
      u_shade: targets.shadeTex,
      u_subClass: targets.sub.classTex,
      u_subAttr: targets.sub.attrTex,
      u_subId: targets.sub.idTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_light: targets.lightTex,
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_roofed: ROOFED,
      u_colors: tables.colors,
      u_roofs: colors.roofs,
      u_accent: colors.accent,
      u_sunDir: frame.sunDir,
      u_lamps: lighting.u_lampShow * clamp01((1 - lighting.u_daylight - 0.25) / 0.55),
      u_moon: frame.moon,
      u_noonLift: colors.noonLift,
      u_onDark: frame.onDark,
      u_strength: frame.strength,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
