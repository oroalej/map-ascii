/**
 * The shadows of clouds, of trees and of whoever moves (shade.ts), over what stands still
 * (shaders/drawings/clouds.ts). They move in every frame, while the ground is drawn anew only a few
 * times a second: so they are put into the copy of it that whoever moves is drawn over (ascii.ts),
 * and never into the ground itself.
 */
import type { CameraState } from '@atlas/shared';
import { characterMeters, ramp, Stuff, STUFFS } from '../characters';
import { classId, MAX_CLASSES } from '../classes';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { gustUniforms } from '../life/gusts';
import { closedSky, fieldUniforms } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import type { Weather } from '../passes';
import { cloudFragment } from '../shaders/drawings/clouds';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, Marked, type DrawingFrame } from './frame';
import { swingUniforms } from '../touch/swing';
import { fieldNow } from './light-field';
import { castShade, SHADE, sunshine, sunShade, throughFog } from './shade';
import { tiltUniforms } from './tilt';
import { shadowFall } from '../sunlight';

/** From where on a shadow is only a few characters, to where it would be a speck: m a character. */
const FAR = [13, 26] as const;

/** The same for the moon's, which are faint. */
const NIGHT = [3, 6] as const;

/** The classes whose characters a shadow makes thinner: all that is made of these, as the ground is. */
const GROWING: readonly number[] = [Stuff.earth, Stuff.grass, Stuff.tree, Stuff.crop];
export const grows = new Int32Array(MAX_CLASSES).fill(1);
for (const [name, stuff] of Object.entries(STUFFS))
  if (!GROWING.includes(stuff)) grows[classId(name)] = stuff === Stuff.roof ? 2 : 0;

/**
 * How dark a cloud's shadow is now, 0–1: as dark as the sun is bright, until the sky has closed and
 * all of the ground is as dim (shaders/glyph.ts `cloudAt`). 0 where nobody would see one.
 */
export function cloudDepth(
  camera: CameraState,
  {
    cloudCover = 0,
    cloudDetail,
    cloudShadows = 1,
    fog = 0,
    shaded = 0,
  }: Pick<Weather, 'cloudCover' | 'cloudDetail' | 'cloudShadows' | 'fog' | 'shaded'>,
  daylight: number,
): number {
  if (!cloudDetail || cloudCover <= 0) return 0;
  const broken = 1 - closedSky(cloudCover);
  const near = 1 - ramp(characterMeters(camera), FAR);
  return daylight * near * broken * cloudShadows * (1 - shaded) * throughFog({ fog });
}
/** A low sun shines in under the clouds (gold.ts): so much of their shadows is left, by its altitude. */
const UNDER = { left: 0.35, sun: [5, 13] } as const;
const depthOf = ({ view, weather, daylight, focused, sunAt }: DrawingFrame) =>
  focused
    ? 0
    : cloudDepth(view.camera, weather, daylight) *
      (UNDER.left + (1 - UNDER.left) * ramp(sunAt?.altitude ?? 90, UNDER.sun));

/** How dark what stands shades the ground under the moon, 0-1: like all shadows, none from afar. */
export const moonShade = ({
  view,
  moonCast,
  focused,
  shadows = 0,
}: Pick<DrawingFrame, 'view' | 'moonCast' | 'focused' | 'shadows'>): number =>
  focused || !moonCast ? 0 : moonCast.shade * shadows * (1 - ramp(characterMeters(view.camera), NIGHT)); // prettier-ignore

/** What `cloudyGlsl` asks for, and where on the ground a character is, m. */
export function cloudUniforms(frame: DrawingFrame) {
  const { weather } = frame;
  return {
    u_cloudCover: weather.cloudCover ?? 0,
    u_cloudSeed: weather.cloudSeed ?? 0,
    ...fieldUniforms(weather.clouds),
    u_cloudOffset: weather.cloudOffset ?? [0, 0],
    u_cloudDepth: depthOf(frame),
    u_meterOrigin: weather.meterOrigin ?? [0, 0],
    u_meterStep: weather.meterStep ?? [0, 0],
  };
}

/** Their program, once it has linked. */
export const linkClouds = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-clouds', fullscreenVertex, cloudFragment);

/**
 * Copies the ground's picks into those that are bound, with the shadows on them, and moved by so many
 * characters while the ground shakes; false: nothing done.
 */
export function shadeGround(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  ground: WebGLTexture,
  shake: readonly [number, number] = [0, 0],
): boolean {
  const moving = sunShade(frame.view.camera, frame);
  const still = programs.shadows ? moving * (frame.shadows ?? 0) : 0;
  const moon = programs.shadows ? moonShade(frame) : 0;
  const gray = frame.focused ? 0 : (frame.weather.gray ?? 0) * frame.daylight;
  if (depthOf(frame) <= 0 && !moving && !moon && !gray) return false;
  // First, or whoever moves would leave the ground round them for a shadow that is not there yet.
  const info = linkClouds(gl, programs);
  if (!info) return false;
  const field = fieldNow(programs)?.field;
  const shade = moving > 0 ? castShade(gl, programs, targets, frame) : undefined;
  const fall = shadowFall(frame.sun ?? frame.moonCast);
  const long = Math.max(shadowFall(frame.sun, !!frame.shown)[2], SHADE.least);
  gl.viewport(0, 0, ...frame.slots);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...cloudUniforms(frame),
      ...gustUniforms(frame.weather, frame.view.cellDev, frame.grid, frame.box),
      ...swingUniforms(frame.touches, frame, fall, 1 / frame.metersPerPx, frame.box[0]),
      ...tiltUniforms(targets, frame),
      u_sunFall: fall,
      u_shade: shade ?? ground,
      u_casts: still || moon ? programs.shadows!.texture : ground,
      u_dark: [shade ? moving : 0, still],
      u_long: long,
      u_moonDark: moon,
      u_known: !!field,
      u_field: field ?? ground,
      u_gray: gray,
      u_sunny: sunshine(frame),
      u_ground: ground,
      u_shake: shake,
      u_grows: grows,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over the shadows: their characters are marked in the stencil (drawings.ts).
  if (shade || still || moon) {
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.stencilFunc(gl.EQUAL, Marked.trees, Marked.trees);
    setChangedUniforms(info, { u_dark: [0, 0], u_moonDark: 0 }, programs.fullUniforms);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  return true;
}
