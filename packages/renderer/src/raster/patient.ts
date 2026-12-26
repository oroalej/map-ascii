/** No tile waits longer than this for what is read beside it, ms. */
const WAIT = 4000;

/**
 * Asks for something that a tile can do without. Where it fails the answer is `missed`. If it is late,
 * one tile waits for it `WAIT` at most, and the next ones not at all until it answers.
 */
export function patiently<Asked, Found, Missed = undefined>(
  look: (asked: Asked) => Promise<Found | undefined>,
  missed?: Missed,
): (asked: Asked) => Promise<Found | Missed | undefined> {
  let late = false;
  return (asked) =>
    new Promise((done) => {
      const timer = setTimeout(
        () => {
          late = true;
          done(missed);
        },
        late ? 0 : WAIT,
      );
      const answer = (found: Found | Missed | undefined) => {
        clearTimeout(timer);
        done(found);
      };
      look(asked).then(
        (found) => {
          late = false;
          answer(found);
        },
        () => answer(missed),
      );
    });
}
