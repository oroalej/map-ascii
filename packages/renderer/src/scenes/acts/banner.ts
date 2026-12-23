import type { Act } from '../act';
import { fitted } from '../fit';
import { lowLetters } from '../font';
import { mix, type Ink } from '../stage';

const PAINT: Ink = 0xfff4d8,
  HEM: Ink = 0xe0503a;
/** Characters from the hem at its sides to the letters. */
const EDGE = 2;

export const banner: Act<'banner'> = (stage, { at, text }, time) => {
  const lines = text.split('\n').map(lowLetters);
  const wideOf = (line: (typeof lines)[number]) =>
    line.reduce((sum, letter) => sum + letter[0]!.length + 1, -1);
  const high = lines[0]![0]!.length + 1;
  const long = Math.max(...lines.map(wideOf));
  // On a narrow screen it does without a hem at its sides, or its letters would be cut off.
  const narrow = long + 2 * EDGE >= stage.cols;
  const cols = narrow ? long : long + 2 * EDGE;
  const rows = lines.length * high + 3;
  const [left, top] = fitted(stage, ...stage.spot(at), cols, rows);
  /** The air runs along it: so many rows higher or lower there. */
  const sways = (col: number) =>
    Math.round(0.8 * Math.sin(col * 0.12 - time * 1.9) * Math.sin(col * 0.031 + time * 0.6));
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < rows; row++) {
      const [end, hem] = [
        !narrow && (col === 0 || col === cols - 1),
        row === 0 || row === rows - 1,
      ];
      const [x, y] = [left + col, top + row + sways(col)];
      if (!end && !hem) stage.clear(x, y);
      else stage.set(x, y, end && hem ? '@' : hem ? '=' : 'H', row ? HEM : mix(HEM, 0xffffff, 0.3));
    }
  lines.forEach((line, i) => {
    let col = Math.floor((cols - wideOf(line)) / 2);
    for (const letter of line) {
      // It moves as one, or nobody could read it.
      const down = top + 2 + i * high + sways(col + 2);
      letter.forEach((dots, row) =>
        [...dots].forEach((dot, k) => {
          if (dot === '#') stage.set(left + col + k, down + row, '#', PAINT);
        }),
      );
      col += letter[0]!.length + 1;
    }
  });
};
