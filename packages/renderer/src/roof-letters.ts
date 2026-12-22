/**
 * The roof letters' CPU side (shaders/roof-letters.ts): how large they are at a zoom, and the pass.
 * Part of the ink layer's module (ink.ts), so it is outside the startup download.
 */
import { setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { GlyphTables } from './glyphs/select';
import type { Programs } from './gpu-context';
import type { Grid, View } from './grid';
import { optionalProgram } from './optional-programs';
import type { FrameLighting } from './passes';
import { fullscreenVertex } from './shaders/fullscreen';
import { INK_SLOT } from './shaders/ink';
import { roofLettersFragment } from './shaders/roof-letters';
import type { ThemeUniforms } from './theme-uniforms';

export const ROOF_LETTERS = {
  /** A roof's letters stand this wide, to the ink's own characters. */
  size: 1,
  /** They are printed on the roof, so they grow with it, and change for others this much smaller. */
  step: Math.SQRT2,
  /** The last of each step's growth, over which the smaller ones come in. */
  change: 0.16,
} as const;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export type RoofType = {
  /** A letter's width at the size on screen and at the next smaller one, m. */
  wide: [number, number];
  /** 0–1: how far the smaller ones have come in. */
  next: number;
};

/**
 * The letters' size on the ground, for letters about `target` px wide where a px is `metersPerPx`.
 * The sizes are the same everywhere and at every zoom, so panning and zooming leave each letter
 * where it stands on its roof.
 */
export function roofType(target: number, metersPerPx: number): RoofType {
  const { step, change } = ROOF_LETTERS;
  // How many steps down from a metre; at a whole number they are the target's own size over √step.
  const at = -Math.log(target * metersPerPx) / Math.log(step) - 0.5;
  const n = Math.floor(at) + 1;
  const part = clamp01((at - Math.floor(at) - (1 - change)) / change);
  return { wide: [step ** -n, step ** -(n + 1)], next: part * part * (3 - 2 * part) };
}

export type RoofFrame = {
  view: View;
  grid: Grid;
  labelGrid: Grid;
  moon: number;
  lighting: FrameLighting;
  onDark: boolean;
  /** 0–1: how far the layer has come in, dimmed by rain. */
  strength: number;
  /** A character's box, device px (ink.ts `inkLattice`). */
  char: readonly [number, number];
  matter: Int32Array;
  sunDir: readonly [number, number];
  atlas: WebGLTexture;
};

/** Set the roofs' letters over the cells. Leaves blending off, as the passes expect. */
export function roofPass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  colors: ThemeUniforms,
  tables: Pick<GlyphTables, 'colors'>,
  frame: RoofFrame,
): void {
  const program = optionalProgram(gl, programs, 'roofs', fullscreenVertex, roofLettersFragment);
  const { view, grid, labelGrid, lighting } = frame;
  const metersPerPx = lighting.u_meterStep[0] / view.cellDev.w;
  if (!program || !(metersPerPx > 0)) return;
  const { wide, next } = roofType(frame.char[0] * ROOF_LETTERS.size, metersPerPx);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, view.width, view.height);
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
      u_overlay: targets.overlayTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_light: targets.lightTex,
      u_atlas: frame.atlas,
      u_height: view.height,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
      u_labelShift: [labelGrid.shiftX, labelGrid.shiftY],
      u_labelCell: [view.labelDev.w, view.labelDev.h],
      u_matter: frame.matter,
      u_colors: tables.colors,
      u_roofs: colors.roofs,
      u_accent: colors.accent,
      u_sunDir: frame.sunDir,
      u_wide: [...wide, next],
      u_lod: wide.map((m) => Math.max(0, Math.log2((INK_SLOT[0] * metersPerPx) / m))),
      u_lamps: lighting.u_lampShow * clamp01((1 - lighting.u_daylight - 0.25) / 0.55),
      u_moon: frame.moon,
      u_noonLift: colors.noonLift,
      u_onDark: frame.onDark,
      u_strength: frame.strength,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
}
