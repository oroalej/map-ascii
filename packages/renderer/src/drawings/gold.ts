/**
 * The low sun's light on all that stands still (shaders/drawings/gold.ts): first on the treetops and
 * the tallest roofs, last in the narrow streets, and back up the same way at sunset. It goes over the
 * ground's characters once they are all there, only while the ground is drawn anew, and only while the
 * sun is low (`goldenLight`): its program is asked for then too.
 */
import { characterMeters, ramp } from '../characters';
import { classId, roofClasses } from '../classes';
import { setChangedUniforms } from '../gpu';
import { fogHues, fogLight, NO_FOG_LIGHT } from '../life/fog-light';
import { mistInk } from '../life/mist';
import { SKY } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import { sunVector } from '../passes';
import { goldFragment, Tall } from '../shaders/drawings/gold';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lampGlow } from '../trees';
import { grows } from './clouds';
import { drawingUniforms, Marked, type Drawing, type DrawingFrame } from './frame';
import { slabPaints, SLABS } from './roofs';
import { tiltUniforms } from './tilt';

/** From where on a character is too much ground for the light on it, to where there is none: m. */
const FAR = [3.4, 6.4] as const;
/** What rain leaves of it. */
const WET = 0.15;

type Light = {
  /** How strong it is on what it reaches, and how much colder and dimmer all else is, 0-1. */
  light: number;
  shade: number;
  /** How far a shadow falls to a m of height. */
  fall: number;
  /** How high the light still is where nothing near is in its way, m: the rest of the town is. */
  rise: number;
  color: readonly [number, number, number];
};
/**
 * The light by the sun's altitude, degrees. A true one would leave the town in the dark, and then have
 * it in the light, all within minutes: so its shadows are shorter than they would be, and it climbs down
 * from the treetops, all through the hour. Photographers measure some 2000 K at 2 degrees, 3500 K a
 * little later, and shade as blue as the sky.
 */
const HOUR: readonly (readonly [number, Light])[] = [
  [-2, { light: 0, shade: 0, fall: 16, rise: 13, color: [1, 0.42, 0.42] }],
  [-0.7, { light: 0.9, shade: 0.8, fall: 15, rise: 8.6, color: [1, 0.5, 0.38] }],
  [0.6, { light: 1, shade: 0.95, fall: 12, rise: 6.6, color: [1, 0.62, 0.28] }],
  [2.4, { light: 1, shade: 1, fall: 8, rise: 3.6, color: [1, 0.72, 0.3] }],
  [5, { light: 1, shade: 1, fall: 4.6, rise: -1, color: [1, 0.75, 0.34] }],
  [8.5, { light: 0.7, shade: 0.65, fall: 2.3, rise: -6, color: [1, 0.84, 0.5] }],
  [13, { light: 0, shade: 0, fall: 1.3, rise: -9, color: [1, 0.94, 0.8] }],
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function goldenLight(altitude: number): Light {
  const next = HOUR.findIndex(([at]) => altitude < at);
  if (next <= 0) return HOUR.at(next)![1];
  const [[from, a], [to, b]] = [HOUR[next - 1]!, HOUR[next]!];
  const t = (altitude - from) / (to - from);
  return {
    light: mix(a.light, b.light, t),
    shade: mix(a.shade, b.shade, t),
    fall: mix(a.fall, b.fall, t),
    rise: mix(a.rise, b.rise, t),
    color: [0, 1, 2].map((i) => mix(a.color[i]!, b.color[i]!, t)) as [number, number, number],
  };
}

/** How much of it there is in a frame, 0-1: none under a closed sky, in the rain or in the legend's focus. */
export function goldShown({
  view,
  weather,
  focused,
}: Pick<DrawingFrame, 'view' | 'weather' | 'focused'>): number {
  if (focused) return 0;
  const open = 1 - ramp(weather.cloudCover ?? 0, [SKY.maxCover, 1]);
  const dry = 1 - (1 - WET) * Math.min(1, 2 * (weather.gloom ?? weather.rain));
  // The mountain is still in the way of it.
  const up = 1 - (weather.shaded ?? 0);
  return open * dry * up * (1 - ramp(characterMeters(view.camera), FAR));
}

/** What stands how high, by its class (`Tall`). */
const TALL = grows.map((kind) => (kind === 2 ? Tall.slab : Tall.ground));
for (const name of roofClasses) TALL[classId(name)] = Tall.roof;
for (const name of SLABS) TALL[classId(name)] = Tall.slab;
for (const name of ['tree_crown', 'tree'] as const) TALL[classId(name)] = Tall.crown;
TALL[classId('trees')] = Tall.wood;

export const drawGold: Drawing = (gl, programs, targets, frame) => {
  const { sunAt, slots, ground, framebuffer, metersPerPx, lighting, theme } = frame;
  const shown = sunAt ? goldShown(frame) : 0;
  const { light, shade, fall, rise, color } = goldenLight(sunAt?.altitude ?? -90);
  if (shown * light <= 0) return;
  const info = optionalProgram(gl, programs, 'ascii-gold', fullscreenVertex, goldFragment);
  if (!info) return;
  // Read from the characters of whoever moves, which start as a copy of these anyway (ascii.ts).
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
  const [x, y] = sunVector(sunAt!);
  const { fog = 0, mist = 0 } = frame.weather;
  const misty = fog + mist > 0 ? fogLight(frame) : NO_FOG_LIGHT;
  const [dim, glow] = fogHues(misty, mistInk(frame.daylight));
  const under = frame.crowned ? targets.sub : targets.subBase;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      u_picks: frame.picks,
      u_baseClass: under.classTex,
      u_baseAttr: under.attrTex,
      u_baseId: under.idTex,
      u_allClass: targets.sub.classTex,
      u_allAttr: targets.sub.attrTex,
      u_allId: targets.sub.idTex,
      u_light: targets.lightTex,
      u_lamps: lampGlow(lighting),
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_tall: TALL,
      u_grows: grows,
      u_slabs: slabPaints(theme.uniforms.roofs),
      u_toSun: [x, y],
      u_fall: fall,
      u_rise: rise,
      u_gold: color,
      u_strong: [light * shown, shade * shown],
      u_altitude: sunAt!.altitude,
      u_across: metersPerPx * frame.box[0],
      u_fog: misty.share,
      u_fogDim: dim!,
      u_fogGlow: glow!,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // The leaves, then what stands in the streets, then all else: each has its own way to be high.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  for (const [part, mask] of [
    [Marked.trees, Marked.trees],
    [Marked.stands, Marked.trees | Marked.stands],
    [0, Marked.trees | Marked.stands],
  ] as const) {
    gl.stencilFunc(gl.EQUAL, part, mask);
    setChangedUniforms(info, { u_part: part }, programs.fullUniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.disable(gl.STENCIL_TEST);
};
