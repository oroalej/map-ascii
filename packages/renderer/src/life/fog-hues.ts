/**
 * How whatever lights the ground anew knows what on it is fog (life/fog-light.ts, life/mist.ts), which
 * has its light already and lies over the ground's own: by its hue, as a character says nothing else
 * about what drew it. The gold on the drawings and the light on the slopes leave it be.
 */
import type { DrawingFrame } from '../drawings/frame';
import { lerp } from '../math';
import { fogLight, type FogLight } from './fog-light';
import { mistInk } from './mist';

/** As shares of all the light in it, so that a mix of two lies straight between them. */
export const pure = (color: readonly number[]) => {
  const all = color.reduce((sum, part) => sum + part, 0);
  return color.map((part) => part / all);
};
/** The two hues that any character of it is between; `ink` is what it has without the sun. */
export const fogHues = ({ color, dim, share }: FogLight, ink: readonly number[]) =>
  [dim, color].map((glow) => pure(ink.map((part, i) => lerp(part, glow[i]!, share))));

/** How far off those it may be, by how few steps a dim color has. */
export const NEAR = 0.02;
export const fogHueGlsl = /* glsl */ `
uniform bool u_foggy;          // whether there is any fog (life/fog-hues.ts), and between which two hues
uniform vec3 u_fogDim;
uniform vec3 u_fogGlow;
bool foggy(vec3 ink) {
  if (!u_foggy) return false;
  vec3 span = u_fogGlow - u_fogDim, off = ink / max(0.01, ink.r + ink.g + ink.b) - u_fogDim;
  return length(off - span * clamp(dot(off, span) / max(0.0001, dot(span, span)), 0.0, 1.0)) < ${NEAR};
}
`;
const NONE = { u_foggy: false, u_fogDim: [0, 0, 0], u_fogGlow: [0, 0, 0] };
export function fogHueUniforms(frame: Pick<DrawingFrame, 'weather' | 'sunAt' | 'daylight'>) {
  const { fog = 0, mist = 0 } = frame.weather;
  if (fog + mist <= 0) return NONE;
  const [u_fogDim, u_fogGlow] = fogHues(fogLight(frame), mistInk(frame.daylight));
  return { u_foggy: true, u_fogDim: u_fogDim!, u_fogGlow: u_fogGlow! };
}
