/**
 * The LED screens of a map that leans (SPEC.md §3 "Tilt"), as lines and flat pieces (drawings/upright.ts):
 * its steel, which is drawn with the still map, and its picture as columns of bright characters. That
 * changes all the time, so it is drawn with whoever moves, right before the steel.
 */
import type { Spot } from '../drawings/upright';
import { pictures, tileAround, Uprights } from '../drawings/upright';
import type { LitScreen } from '../life/streaks';
import type { Tilt } from '../tilt';
import { SLIDES } from './slides';

const STEEL = { ink: 0xc6d0dc, dim: 0x8c97a6, off: 0x555b66 } as const;
/** How far out its posts stand, as a share of half its width. */
export const POSTS = 0.6;
/** How many characters across a column of its picture is seen at least: narrower ones go together. */
const LEAST = 1;

const PICTURES = pictures({
  // prettier-ignore
  lit: ['p', '', '@#@@\n#@%@\n@@#@\n%@@#', '@#\n#@', '@'],
  off: ['p', '', '-=--\n--=-\n=---', '-=\n--', '-'],
  back: ['m', '', '+----\n|\\  /\n| \\/ \n| /\\ \n|/  \\\n+----', '+--\n|\\/\n|/\\\n+--', '+-'],
});
/** For their steel, or for their pictures `over` it. */
export const screenList = (over = false) => new Uprights(PICTURES, over);

const inkOf = (colors: readonly (readonly number[])[]) =>
  [0, 1, 2].reduce((ink, k) => {
    const mean = colors.reduce((sum, color) => sum + color[k]!, 0) / colors.length;
    return ink * 256 + Math.round(255 * Math.min(1, mean));
  }, 0);

/** So many columns side by side look like one: as few as are seen, for so many characters across a meter of it. */
export function together(
  columns: NonNullable<LitScreen['columns']>,
  width: number,
  across: number,
) {
  let each = 1;
  while (each < SLIDES.columns && (width / SLIDES.columns) * each * across < LEAST) each *= 2;
  return Array.from({ length: SLIDES.columns / each }, (_, i) =>
    inkOf(columns.slice(i * each, (i + 1) * each)),
  );
}

/**
 * How many characters there are across a meter of a screen, whose columns are seen to go up `out` from
 * the middle of the view, canvas px. `character` is how wide and tall one is, m.
 */
export function acrossOf(
  [east, south]: LitScreen['way'],
  out: readonly [number, number],
  [wide, tall]: readonly [number, number],
) {
  const [x, y] = [out[0] / wide, out[1] / tall];
  return Math.abs((south / wide) * y + (east / tall) * x) / (Math.hypot(x, y) || 1);
}

/** Its corners and what is on them: so many m to the right for whoever is before it, and so high up. */
function spotsOf(list: Uprights<'lit' | 'off' | 'back'>, { at, way }: LitScreen) {
  const [x, y] = list.at(at);
  return (right: number, up: number): Spot => [
    x + way[1] * right * list.meter,
    y - way[0] * right * list.meter,
    up,
  ];
}

/** Adds what of one stands still: its posts, its frame from behind, and its front without a picture. */
export function standSteel(list: Uprights<'lit' | 'off' | 'back'>, screen: LitScreen) {
  const { width, high, tall, foot } = screen;
  const spot = spotsOf(list, screen);
  const [low, top, half] = [high - tall / 2, high + tall / 2, width / 2];
  for (const right of [-POSTS * half, POSTS * half])
    list.line(spot(right, foot), spot(right, low), { ink: STEEL.ink, thick: true });
  list.sheet(spot(-half, low), spot(half, low), spot(-half, top), { front: 'off', back: null, every: 3, ink: STEEL.off }); // prettier-ignore
  list.sheet(spot(half, low), spot(-half, low), spot(half, top), { front: 'back', back: null, every: 3, ink: STEEL.dim }); // prettier-ignore
}

/** What each list has been filled with. */
const filled = new WeakMap<Uprights<'lit' | 'off' | 'back'>, string>();

/** Fills a list with the pictures of those that are on, unless it has them already. */
export function showPictures(
  list: Uprights<'lit' | 'off' | 'back'>,
  screens: readonly (LitScreen & { x: number; y: number })[],
  { middle }: Pick<Tilt, 'middle'>,
  character: readonly [number, number],
) {
  const shown = screens.flatMap((screen) => {
    const { columns, width, way, x, y } = screen;
    if (!columns) return [];
    const across = acrossOf(way, [x - middle[0], y - middle[1]], character);
    return [{ screen, inks: together(columns, width, across) }];
  });
  const key = JSON.stringify([character[0], shown.map(({ screen, inks }) => [screen.at, inks])]);
  if (filled.get(list) === key) return;
  filled.set(list, key);
  const [lng, lat] = shown[0]?.screen.at ?? [0, 0];
  list.begin(tileAround({ lng, lat }));
  for (const { screen, inks } of shown) {
    const spot = spotsOf(list, screen);
    const { width, high, tall } = screen;
    const [low, top, each] = [high - tall / 2, high + tall / 2, width / inks.length]; // prettier-ignore
    inks.forEach((ink, i) => {
      const from = i * each - width / 2;
      // It shines by itself, by day and by night.
      list.sheet(spot(from, low), spot(from + each, low), spot(from, top), { front: 'lit', back: null, ink, lit: 1, every: 4 * character[0] }); // prettier-ignore
    });
  }
}
