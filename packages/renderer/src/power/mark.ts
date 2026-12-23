/**
 * How the shaders know of a brownout: a mark in the light texture's B (life/lights.ts), from 64 to
 * 127, on each cell without power, and in it how many rooms have a candle by now. The lights there
 * are left out of the texture (power.ts); the ones that only the shaders know of, as the windows,
 * they leave out by the mark.
 */
const MARK = { from: 64, to: 127 } as const;

export const markOf = (candles: number) => MARK.from + Math.round(candles * (MARK.to - MARK.from));
/** Whether `b`, a texel's B in a shader, is such a mark, and not a lamp's head or nothing. */
export const cutGlsl = (b: string) => `(${b} > 0.2 && ${b} < 0.55)`;
/** The share of rooms with a candle that it says. */
export const candlesGlsl = (b: string) =>
  `((${b} * 255.0 - ${MARK.from}.0) / ${MARK.to - MARK.from}.0)`;
