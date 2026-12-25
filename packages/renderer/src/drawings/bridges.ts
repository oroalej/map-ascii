/**
 * Bridges as ASCII drawings (shaders/drawings/bridges.ts), over the ground's characters and under the
 * streets' paint: first the shadows they throw on the water, then their decks.
 */
import { ramp } from '../characters';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { roadPlace } from '../roads';
import { bridgeFragment, bridgeVertex } from '../shaders/drawings/bridges';
import { shadowFall } from '../sunlight';
import { moonShade } from './clouds';
import type { DrawingFrame } from './frame';
import { sunShade } from './shade';

export const linkBridges = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-bridges', bridgeVertex, bridgeFragment);

/** Of its height: how long a deck's shadow is at least, so that one sees at noon too that it is high up. */
const LEAST = 0.75;
/** How far a shadow falls to a m of height, m: `LEAST` of it at noon, and none without a sun or a bright moon. */
export function deckFall(
  frame: Pick<
    DrawingFrame,
    'sun' | 'moonCast' | 'view' | 'daylight' | 'focused' | 'weather' | 'shadows'
  >,
) {
  const { sun, moonCast, view } = frame;
  const strength = sun ? sunShade(view.camera, frame) : moonShade(frame);
  const [east, south, ratio] = shadowFall(sun ?? moonCast);
  const far = Math.max(ratio, LEAST) * ramp(strength, [0, 0.2]);
  return { east: east * far, south: south * far, strength };
}

/** `place` is what `placeUniforms` gives (streets.ts), which draws these between its own. Whether there were any. */
export function drawBridges(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  place: Record<string, unknown>,
): boolean {
  const { layers, view, grid, placement, slots, metersPerPx } = frame;
  const all = [
    ...layers.region.map(({ tile, mesh }) => ({ tile, bridges: mesh.region.roads?.bridges })),
    ...layers.tiles.map(({ tile, mesh }) => ({ tile, bridges: mesh.roads?.bridges })),
  ].filter(({ bridges }) => bridges);
  if (!all.length) return false;
  const program = linkBridges(gl, programs);
  if (!program) return false;
  const { east, south, strength } = deckFall(frame);
  gl.useProgram(program.program);
  setChangedUniforms(program, { ...place, u_slots: slots, u_sunny: strength }, programs.fullUniforms); // prettier-ignore
  for (const u_fall of [
    [east / metersPerPx, south / metersPerPx, 1],
    [0, 0, 0],
  ])
    for (const { tile, bridges } of all) {
      const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(program, { u_place, u_fall }, programs.fullUniforms);
      gl.bindVertexArray(bridges!.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bridges!.count);
    }
  return true;
}
