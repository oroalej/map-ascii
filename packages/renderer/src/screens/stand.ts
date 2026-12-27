/**
 * The LED screens of a map that leans (SPEC.md §3 "Tilt"), as lines and flat pieces (drawings/upright.ts):
 * its steel, and its picture as columns of bright characters. That changes all the time, so it is drawn
 * with whoever moves, and not with the still map.
 */
import type { Spot } from '../drawings/upright';
import { pictures, Uprights } from '../drawings/upright';
import type { LitScreen } from '../life/streaks';
import { SLIDES, type Rgb } from './slides';

const STEEL = { ink: 0xc6d0dc, dim: 0x8c97a6, off: 0x555b66 } as const;
/** How far out its posts stand, as a share of half its width. */
const POSTS = 0.6;
/** How many characters across a column of its picture has at least: narrower ones go together. */
const LEAST = 1.7;

const PICTURES = pictures({
  // prettier-ignore
  lit: ['p', '', '@#@@\n#@%@\n@@#@\n%@@#', '@#\n#@', '@'],
  off: ['p', '', '-=--\n--=-\n=---', '-=\n--', '-'],
  back: ['m', '', '+----\n|\\  /\n| \\/ \n| /\\ \n|/  \\\n+----', '+--\n|\\/\n|/\\\n+--', '+-'],
});
export const screenList = () => new Uprights(PICTURES);

const inkOf = (colors: readonly (readonly number[])[]) =>
  [0, 1, 2].reduce((ink, k) => {
    const mean = colors.reduce((sum, color) => sum + color[k]!, 0) / colors.length;
    return ink * 256 + Math.round(255 * Math.min(1, mean));
  }, 0);

/** So many columns side by side look like one: as few as there is room for. */
export function together(
  columns: readonly Rgb[] | LitScreen['columns'],
  width: number,
  character: number,
) {
  let each = 1;
  while (each < SLIDES.columns && (width / SLIDES.columns) * each < LEAST * character) each *= 2;
  return Array.from({ length: SLIDES.columns / each }, (_, i) =>
    columns ? inkOf(columns.slice(i * each, (i + 1) * each)) : undefined,
  );
}

/** Adds one to a list, for characters so wide, m. */
export function standScreen(
  list: Uprights<'lit' | 'off' | 'back'>,
  screen: LitScreen,
  character: number,
) {
  const { at, way, width, high, tall, foot, columns } = screen;
  const [x, y] = list.at(at);
  // To the right for whoever is before it.
  const along = [way[1], -way[0]] as const;
  const spot = (right: number, up: number): Spot => [
    x + along[0] * right * list.meter,
    y + along[1] * right * list.meter,
    up,
  ];
  const [low, top, half] = [high - tall / 2, high + tall / 2, width / 2];
  for (const right of [-POSTS * half, POSTS * half])
    list.line(spot(right, foot), spot(right, low), { ink: STEEL.ink, thick: true });
  list.sheet(spot(half, low), spot(-half, low), spot(half, top), { front: 'back', back: null, every: 3, ink: STEEL.dim }); // prettier-ignore
  const inks = together(columns, width, character);
  const each = width / inks.length;
  inks.forEach((ink, i) => {
    const from = i * each - half;
    list.sheet(spot(from, low), spot(from + each, low), spot(from, top), {
      front: ink === undefined ? 'off' : 'lit',
      back: null,
      ink: ink ?? STEEL.off,
      // It shines by itself, by day and by night.
      lit: ink === undefined ? 0 : 1,
      every: 4 * character,
    });
  });
}
