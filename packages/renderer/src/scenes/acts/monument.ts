import type { Act } from '../act';
import { sprite } from '../sprite';
import { mix, On, type Ink, type Plan } from '../stage';

/** Whoever stands on top, an arm raised. */
const FIGURE: Plan = {
  glyphs: ['  @/', ' ## ', '/## ', ' ## '],
  parts: ['  gg', ' gg ', 'ggg ', ' gg '],
  inks: { g: 0xffd24a },
};
const WHITE: Ink = 0xf4f2ea,
  SHADE: Ink = 0x9aa0ae,
  STEP: Ink = 0xb08a68,
  GOLD: Ink = 0xffd24a;
/** How many rows its base takes, and how much of its height the figure doesn't. */
const BASE = 4;

/** From the front, its foot at a place. */
export const monument: Act<'monument'> = (stage, { at, tall, portraits = 0 }) => {
  const [x, y] = stage.spot(at);
  if (!stage.sees(x, y, tall)) return;
  const rows = Math.max(BASE + 7, Math.round(tall / stage.tall));
  const [middle, foot] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  /** One course of stone, `half` characters to each side, lit from the left. */
  const course = (row: number, half: number, glyph: string, ink: Ink, ends = '##') => {
    for (let i = -half - 1; i <= half + 1; i++) {
      if (Math.abs(i) > half) {
        stage.clear(middle + i, row);
        continue;
      }
      const drawn = i === -half ? ends[0]! : i === half ? ends[1]! : glyph;
      stage.set(middle + i, row, drawn, i > half * 0.35 ? mix(ink, 0, 0.42) : ink, On.lit);
    }
  };
  // Round steps, each narrower than the one below it.
  course(foot, 12, '=', STEP, '()');
  course(foot - 1, 10, '#', STEP, '(#');
  // The portraits go round the drum of its base: as many of them as there are.
  const drum = Math.max(8, Math.ceil(portraits / 2) + 1);
  course(foot - 2, drum, '#', mix(STEP, 0, 0.35));
  course(foot - 3, drum, '=', mix(STEP, 0xffffff, 0.25));
  for (let n = 0; n < portraits; n++)
    stage.set(middle + n - (portraits >> 1), foot - 2, n & 1 ? 'O' : '0', GOLD, On.lit);
  // The column, with a broad cap under the figure's feet.
  const cap = foot - rows + FIGURE.glyphs.length;
  for (let row = cap + 2; row <= foot - BASE; row++)
    course(row, 2, row & 1 ? '#' : 'H', WHITE, '||');
  course(foot - BASE, 4, '#', WHITE, '/\\');
  course(cap + 1, 3, '=', WHITE, '\\/');
  course(cap, 4, '#', mix(WHITE, SHADE, 0.2), '[]');
  sprite(stage, FIGURE, middle - 1, cap - FIGURE.glyphs.length);
};
