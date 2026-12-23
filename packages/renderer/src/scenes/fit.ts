import { clamp, type Stage } from './stage';

/** How far of its own width something slides to be seen whole, and no further: then the map left it. */
const SLIDES = 0.62;

/**
 * The top left character of something `cols` by `rows` large with its middle at a place. On a narrow
 * screen it slides to the side as far as it has to, or a phone would show half a word.
 */
export function fitted(stage: Stage, x: number, y: number, cols: number, rows: number) {
  const left = Math.round(x / stage.wide - cols / 2),
    top = Math.round(y / stage.tall - rows / 2);
  const seen = clamp(left, 1, Math.max(1, stage.cols - cols - 1));
  const most = Math.round(cols * SLIDES);
  return [left + clamp(seen - left, -most, most), top] as const;
}
