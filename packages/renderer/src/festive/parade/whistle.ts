/** A drum major whistles about this often, s: what is heard then, and seen on a map that leans. */
export const WHISTLES = 23;
/** On that, the majorettes throw their batons, s after it: only where one sees how high (festive/stand). */
export const BATONS = 0.7;

/** Which of the whistles of a band was the last, and how long ago that was, s. */
export function whistleOf(time: number, index: number) {
  const turn = time / WHISTLES + index * 0.37;
  const nth = Math.floor(turn);
  return { nth, age: (turn - nth) * WHISTLES };
}
