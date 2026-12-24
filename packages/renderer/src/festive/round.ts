/** One open umbrella by itself, over whoever holds it: a round of one color that one sees from afar. */
import { mix, scaleOf, type Stage } from '../scenes/stage';
import { umbrella, UMBRELLAS } from './weather';

/** Where the map's own is but `{*}`, as small as a candle, and where it is one character. */
const ROUNDS: Readonly<Record<number, readonly string[]>> = {
  2: ['/##\\', '\\##/'],
  3: ['(@)'],
};
/** With its middle at a place, m; `n` for its color, or `ink`. */
export function round(
  stage: Stage,
  n: number,
  x: number,
  y: number,
  on = 0,
  ink = UMBRELLAS[n % 8]!,
) {
  const size = scaleOf(stage);
  const art = ROUNDS[size];
  if (!art) return umbrella(stage, n, x, y, size, on);
  if (!stage.sees(x, y, 4 * stage.wide)) return;
  const [left, top] = [Math.round(x / stage.wide - art[0]!.length / 2), Math.round(y / stage.tall - art.length / 2)]; // prettier-ignore
  stage.whole(x, y, () =>
    art.forEach(
      (line, row) =>
      // The light is from the top left.
      [...line].forEach((glyph, col) => stage.set(left + col, top + row, glyph, row ? mix(ink, 0, 0.26) : mix(ink, 0xffffff, col === 1 ? 0.3 : 0.1), on)), // prettier-ignore
    ),
  );
}
