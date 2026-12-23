/** Small drawings of the scenes that always face us, like a bell or a seal: character by character. */
import { On, type Ink, type Plan, type Stage } from './stage';

/**
 * Draws a plan as it is, not turned, its top left character in a column and a row. A `_` in its
 * parts keeps the ground clear there, and a space leaves what is there.
 */
export function sprite(
  stage: Stage,
  { glyphs, parts, inks }: Plan,
  left: number,
  top: number,
  on: number = On.lit,
) {
  glyphs.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      const part = parts[row]![col] ?? ' ';
      if (part === '_') stage.clear(left + col, top + row, on);
      else if (part !== ' ') stage.set(left + col, top + row, line[col]!, inks[part]!, on);
    }
  });
}

/** Light on one character of the map: of a color, 0-1 strong. */
export function lighten(stage: Stage, col: number, row: number, color: Ink, share: number) {
  if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) return;
  const { light } = stage;
  const i = (row * stage.cols + col) * 4;
  light[i] = light[i]! + (color >> 16) * share;
  light[i + 1] = light[i + 1]! + ((color >> 8) & 255) * share;
  light[i + 2] = light[i + 2]! + (color & 255) * share;
  // What is lit is seen again as by day.
  light[i + 3] = light[i + 3]! + (255 - light[i + 3]!) * share * 0.8;
}

/**
 * Darkens the map in a circle, by `share` in its middle, so that what is bright there stands out:
 * the eye does the same.
 */
export function darken(stage: Stage, x: number, y: number, radius: number, share: number) {
  const { wide, tall, cols, rows, light } = stage;
  const [left, right] = [Math.floor((x - radius) / wide), Math.ceil((x + radius) / wide)];
  const [top, bottom] = [Math.floor((y - radius) / tall), Math.ceil((y + radius) / tall)];
  for (let row = Math.max(0, top); row < Math.min(rows, bottom); row++)
    for (let col = Math.max(0, left); col < Math.min(cols, right); col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      // Math.hypot is several times slower, and this runs for every character.
      const out = Math.sqrt(dx * dx + dy * dy) / radius;
      if (out >= 1) continue;
      const kept = 1 - share * Math.min(1, (1 - out) * 3);
      const i = (row * cols + col) * 4;
      for (let k = 0; k < 4; k++) light[i + k] = light[i + k]! * kept;
    }
}
