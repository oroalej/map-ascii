/**
 * Trees, as ASCII drawings (drawings.ts): each one its own, by its kind and its seed, from a mark
 * for a crown of two characters to clumps, fronds and blossom (shaders/drawings/trees.ts). They
 * stand where the painted ones do (trees.ts `treeStands`), which leave their place to them.
 */
import type { CameraState } from '@atlas/shared';
import { isFar } from '../characters';
import { classId } from '../classes';
import { setChangedUniforms } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { bedFragment, inkTreeFragment, inkTreeVertex } from '../shaders/drawings/trees';
import { fullscreenVertex } from '../shaders/fullscreen';
import { crownOver, lampGlow, sunOver, treeStands } from '../trees';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';

const PROGRAM = 'ink-trees';
const TREE = classId('tree');

/** Whether they draw here, so that nothing has to paint the crowns under them. */
export const treesDrawn = (programs: Programs, camera: CameraState): boolean =>
  !isFar(camera) && !!programs.optional?.get(PROGRAM)?.info;

const windOf = ({ weather: { wind }, time }: DrawingFrame) => ({
  u_time: time,
  u_wind: wind?.strength ?? 0,
  u_windDir: wind?.dir ?? [1, 0],
});

/** Fields, flower beds, hedges and the floor of a wood: under whoever walks there. */
export const drawBeds: Drawing = (gl, programs, targets, frame) => {
  if (isFar(frame.view.camera)) return;
  const program = optionalProgram(gl, programs, 'ink-beds', fullscreenVertex, bedFragment);
  if (!program) return;
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    { ...drawingUniforms(targets, frame), ...windOf(frame), u_life: targets.lifeTex },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

export const drawTrees: Drawing = (gl, programs, targets, frame) => {
  const { view, theme, lighting } = frame;
  // From afar a tree is less than a character, and the ground's say where they are.
  if (isFar(view.camera)) return;
  const drawn = treesDrawn(programs, view.camera);
  const program = optionalProgram(gl, programs, PROGRAM, inkTreeVertex, inkTreeFragment);
  if (!program) return;
  // One more frame, without the painted crowns.
  if (!drawn) programs.waiting = true;
  const stands = treeStands(gl, programs, program, targets, frame, 4);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...lighting,
      ...drawingUniforms(targets, frame),
      ...stands.uniforms,
      u_slots: frame.slots,
      u_over: crownOver(),
      u_baseAttr: targets.subBase.attrTex,
      u_glyphs: targets.glyphTex,
      u_life: targets.lifeTex,
      u_fixtures: targets.fixtureTex,
      u_shade: targets.shadeTex,
      u_light: targets.lightTex,
      u_sun: sunOver(frame.sun),
      u_noonLift: theme.uniforms.noonLift,
      u_moon: frame.moon,
      u_lamps: lampGlow(lighting),
      u_held: ((frame.held[TREE >>> 5]! >>> (TREE & 31)) & 1) === 1,
      ...windOf(frame),
    },
    programs.fullUniforms,
  );
  stands.bushes();
  stands.woods();
  stands.mapped();
};
