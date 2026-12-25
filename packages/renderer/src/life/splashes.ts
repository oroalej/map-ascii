/**
 * How the first drops of a hard rain jump off a roof, character by character, as its edge comes over
 * (rain-front.ts). Each lights up twice at most and never sooner than half a second after the first
 * time: no place on the map gets brighter more than twice in any second (WCAG 2.3.1).
 */
export const SPLASHES = {
  /** How many of the characters have one, on a roof and beside it, 0-1. */
  share: { roof: 0.94, ground: 0.12 },
  /** It comes so many seconds after the edge, and with a chance of `twice` once more, so many later. */
  first: [0, 0.24],
  twice: 0.4,
  again: [0.7, 1.35],
  /** How long one is seen, s; and when the last is over. */
  seconds: 0.46,
  over: 2.05,
  /** The rain itself is seen so long after them, s, or its strokes would cut the line to pieces. */
  before: 0.4,
} as const;

/** When a character's splashes begin, s after the edge, by its dice, 0-1 each: the shader's twin, for the tests. */
export const splashesAt = (dice: readonly [number, number, number]): number[] => {
  const { first, again, twice } = SPLASHES;
  const at = first[0] + (first[1] - first[0]) * dice[0];
  return dice[2] < twice ? [at, at + again[0] + (again[1] - again[0]) * dice[1]] : [at];
};
