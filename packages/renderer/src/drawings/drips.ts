/**
 * The trees that drip after the rain (shaders/drawings/drips.ts), over streets and roofs alike and
 * under the crowns. Asked for only once a tree has something to drip.
 */
import { isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { showerUniforms } from '../life/cloudburst';
import { dripping, dropsOf } from '../life/drips';
import { optionalProgram } from '../optional-programs';
import { dripFragment, dripVertex } from '../shaders/drawings/drips';
import { treeStands } from '../trees';
import { drawingUniforms, windUniforms, type Drawing } from './frame';

/** None in a frame that stands still, nor where motion is reduced. */
export const drawDrips: Drawing = (gl, programs, targets, frame) => {
  const { weather, time, crowned, view, theme, lighting } = frame;
  const { rain, wet = 0, bursts } = weather;
  const drips = dripping(wet, rain) > 0 || !!bursts?.some((one) => dripping(one.wet, one.rain) > 0);
  if (crowned || !time || !drips || isFar(view.camera)) return;
  const program = optionalProgram(gl, programs, 'ink-drips', dripVertex, dripFragment);
  if (!program) return;
  const stands = treeStands(gl, programs, program, targets, frame);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      ...drawingUniforms(targets, frame),
      ...stands.uniforms,
      ...windUniforms(frame),
      u_slots: frame.slots,
      u_rain: rain,
      u_wet: wet,
      ...showerUniforms(frame),
      u_noonLift: theme.uniforms.noonLift,
      u_daylight: lighting.u_daylight,
      u_moon: frame.moon,
    },
    programs.fullUniforms,
  );
  stands.loose(6 * dropsOf(frame.box[0] * frame.metersPerPx));
};
