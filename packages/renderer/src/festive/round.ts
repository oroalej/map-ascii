/** One open umbrella by itself, over whoever holds it: a round of one color that one sees from afar. */
import { glides } from '../scenes/people';
import { mix, scaleOf, type Ink, type Stage } from '../scenes/stage';
import { umbrella, UMBRELLAS } from './weather';

/** Where the map's own is but `{*}`, as small as a candle, and where it is one character. */
const ROUNDS: Readonly<Record<number, readonly string[]>> = {
  2: ['/##\\', '\\##/'],
  3: ['(@)'],
};
/** With its middle at a place, m; `n` for its color, or `ink`. `lamp`: the color its tip shines in. */
export function round(
  stage: Stage,
  n: number,
  x: number,
  y: number,
  on = 0,
  ink: Ink = UMBRELLAS[n % 8]!,
  lamp?: Ink,
  /** Who walks under it, if they do. */
  who?: string,
) {
  const size = scaleOf(stage);
  const art = ROUNDS[size];
  if (!art) return umbrella(stage, n, x, y, size, on, ink, who);
  if (!stage.sees(x, y, 4 * stage.wide)) return;
  if (who !== undefined && glides(stage, who, x, y, art.map((line, row) => [line, row ? 'dddd' : 'lclll'.slice(0, line.length)] as const), { paint: ink, crown: lamp ?? mix(ink, 0xffffff, 0.3) }, on)) return; // prettier-ignore
  const [left, top] = [Math.round(x / stage.wide - art[0]!.length / 2), Math.round(y / stage.tall - art.length / 2)]; // prettier-ignore
  const tip = lamp === undefined ? mix(ink, 0xffffff, 0.3) : mix(lamp, 0xffffff, 0.35);
  stage.whole(x, y, () =>
    art.forEach((line, row) =>
      // The light is from the top left.
      [...line].forEach(
        (glyph, col) =>
        stage.set(left + col, top + row, glyph, row ? mix(ink, 0, 0.26) : col === 1 ? tip : mix(ink, 0xffffff, 0.1), on), // prettier-ignore
      ),
    ),
  );
}
