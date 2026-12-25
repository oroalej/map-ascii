/** Puts the cloud that spills over a mountain's ridge (pour.ts) on the map. */
import type { Relief } from '@atlas/shared';
import { characterMeters, ramp } from '../characters';
import { drawingUniforms, type Drawing } from '../drawings/frame';
import { setChangedUniforms, type GL } from '../gpu';
import { trailUniforms, type TrailPoint } from '../life/mist';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { overUniforms } from './dawn-drawing';
import { leftAt, lies, smoothTexture } from './drawing';
import type { MountainShadow } from './horizon';
import type { CloudLight } from './light';
import { tonguesAt, type PourField } from './pour';
import { pourFragment } from './pour-shader';

/** From where one looks down on it to where one is in it, m to a character. */
const CLOSE = [6, 1.6] as const;
/** How many of its characters there are close up, under whoever is out in it. */
const WISPS = 0.34;

const textures = new WeakMap<ProgramInfo, { texture: WebGLTexture; of: PourField }>();
function pourTexture(gl: GL, info: ProgramInfo, { cols, rows }: Relief, field: PourField) {
  const known = textures.get(info);
  if (known?.of === field) return known.texture;
  if (known) gl.deleteTexture(known.texture);
  const texture = smoothTexture(gl, gl.RGBA8, gl.RGBA, cols, rows, field.data);
  textures.set(info, { texture, of: field });
  return texture;
}

export type PourFrame = {
  relief: Relief;
  field: PourField;
  /** How much of it there is, 0–1. */
  amount: number;
  shadow: MountainShadow;
  light: CloudLight;
  trail: readonly TrailPoint[];
  /** The real clock, s. */
  clock: number;
};

/** `tops`: from above, over everybody; else what is left of it close up, among them. */
export function drawPour(
  [gl, programs, targets, frame]: Parameters<Drawing>,
  { relief, field, amount, shadow, light, trail, clock }: PourFrame,
  tops: boolean,
): void {
  const near = leftAt(frame.view.camera);
  const share = tops ? near : WISPS * (1 - near);
  if (share <= 0) return;
  const info = optionalProgram(gl, programs, 'ascii-cloud-pour', fullscreenVertex, pourFragment);
  if (!info) return;
  const wide = characterMeters(frame.view.camera);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...lies(relief, frame),
      ...trailUniforms(trail),
      ...overUniforms(gl, programs, relief, shadow),
      u_pour: pourTexture(gl, info, relief, field),
      u_characters: wide,
      u_amount: amount,
      u_sill: field.sill,
      u_close: ramp(-wide, [-CLOSE[0], -CLOSE[1]]),
      u_share: share,
      u_time: frame.time,
      u_tongues: tonguesAt(clock),
      u_sunward: light.sunward,
      u_lit: light.lit,
      u_dim: light.dim,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
