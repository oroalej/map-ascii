/** The walls that are seen because buildings lean (tilt.ts), one rectangle each (shaders/drawings/walls.ts). */
import type { ProgramInfo } from '../program-info';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { roadPlace } from '../roads';
import type { DrawingFrame } from './frame';

/** Draws with this program, which is in use and has all its other uniforms, over each wall in view, or only in tiles with shops. */
export function drawEachWall(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  targets: CellTargets,
  { layers, placement, view, grid }: DrawingFrame,
  shops = false,
) {
  for (const { tile, mesh } of layers.tiles) {
    if (!mesh.walls?.count || (shops && !mesh.walls.shops)) continue;
    const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    setChangedUniforms(program, { u_place }, programs.fullUniforms);
    gl.bindVertexArray(mesh.walls.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, mesh.walls.count);
  }
}
