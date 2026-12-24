/**
 * How the shaders know of a brownout: a mark in the light texture's B (life/lights.ts), from 64 to
 * 127, on each cell without power, and in it how many rooms have a candle by now. The lights there
 * are left out of the texture (power.ts); the ones that only the shaders know of, as the windows,
 * they leave out by the mark.
 */
const MARK = { from: 64, to: 127 } as const;

export const markOf = (candles: number) => MARK.from + Math.round(candles * (MARK.to - MARK.from));
/** And on a cell of a building there that has light by a generator of its own (power/generators.ts). */
export const OWN_MARK = 38;
export const ownGlsl = (b: string) => `(${b} > 0.1 && ${b} < 0.2)`;
/** Whether `b`, a texel's B in a shader, is such a mark, and not a lamp's head or nothing. */
export const cutGlsl = (b: string) => `(${b} > 0.2 && ${b} < 0.55)`;
/** What tells the light of the crew's truck (power/beacon.ts) from other beams (life/lights.ts `TORCH_LIGHT`). */
export const BEACON_LIGHT = { seed: 3, color: [1, 0.5, 0.06] } as const;
/** And the light of the arcs at a line that is down (storm/sparks.ts), which reaches so far, m. */
export const ARC_LIGHT = { seed: 4, color: [0.8, 1.15, 1.5], reach: 17 } as const;
/** And the light of a house on fire (fire/light.ts), as deep as its flames. */
export const FIRE_LIGHT = { seed: 5, color: [1, 0.45, 0.14] } as const;
/** The share of rooms with a candle that it says. */
export const candlesGlsl = (b: string) =>
  `((${b} * 255.0 - ${MARK.from}.0) / ${MARK.to - MARK.from}.0)`;
