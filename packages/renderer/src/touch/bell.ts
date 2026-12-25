/** The bell of a church that rings (`TouchScene.rings`), which swings over it when it is clicked and when it rings by the clock. */
import { print } from './art';
import type { Pen, Touch } from './touches';

/** When it strikes if it is clicked, and for how long each stroke is seen, s. */
const CLICKED = [0.1, 1, 1.9] as const;
const STROKE = 1.4;
/** One swing, and how long it takes to come to rest after a stroke that no other follows soon, s. */
const SWINGS = 0.9;
const RESTS = 1.5;
/** Strokes that lie no farther apart keep it swinging from one to the next, s. */
const KEEPS = 2.6;
/** Fresh, and as its sound dies away: paler than the gold of the roof below, which the click selects. */
const GOLD = [0xfff3cf, 0xffd257, 0xd09f3a] as const;
/** From how many m a character it is only one of them: a church has room for it longer than a house. */
const FAR = 2.6;

/**
 * It hangs from the middle of its first row: with its mouth to the left, down and to the right. Bare
 * all round, or the strokes of the roof would run into it.
 */
const SWING = [
  [' ·····     ', '··.-^·     ', '·\\··|·     ', "·o\\_'·     ", '······     '],
  ['   ·····   ', '   ·.^.·   ', '  ··|·|··  ', '  ·/_o_\\·  ', '  ·······  '],
  ['     ····· ', '     ·^-.··', '     ·|··/·', "     ·'_/o·", '     ······'],
];
const FROM_AFAR = [['·/·'], ['·A·'], ['·\\·']];

/** Which side it is out to, -1 to 1: all the way at each stroke, to either side in turn. */
export function leanOf(age: number, strokes: readonly number[]): number {
  const next = strokes.findIndex((at) => at > age);
  const last = (next < 0 ? strokes.length : next) - 1;
  const side = (stroke: number) => (stroke % 2 ? -1 : 1);
  const since = last < 0 ? Infinity : age - strokes[last]!;
  const until = next < 0 ? Infinity : strokes[next]! - age;
  if (since + until <= KEEPS) return side(last) * Math.cos((since / (since + until)) * Math.PI);
  // It is pulled up for the next one.
  if (until < SWINGS) return side(next) * (1 - until / SWINGS);
  return since < RESTS
    ? side(last) * Math.cos((since / SWINGS) * Math.PI) * (1 - since / RESTS)
    : 0;
}

/** Over a church's name, which stands on its middle: so many characters up, and no more than so many m. */
const RAISED = { rows: 8, meters: 22 } as const;

/** The bell over a church, struck so many s from now; `raised` clear of its name. */
export const ringBell = (
  at: Touch['at'],
  key: string,
  strokes: readonly number[] = CLICKED,
  raised = false,
): Touch => ({
  at,
  key,
  seconds: strokes.at(-1)! + RESTS,
  layer: 'over',
  draw(under) {
    const { age, wide, tall } = under;
    const up = raised ? Math.round(Math.min(RAISED.rows, RAISED.meters / tall)) : 0;
    const pen: Pen = {
      ...under,
      mark: (glyph, across, down, ...how) => under.mark(glyph, across, down - up, ...how),
    };
    const lean = leanOf(age, strokes);
    const look = lean > 0.35 ? 0 : lean < -0.35 ? 2 : 1;
    print(pen, (wide < FAR ? SWING : FROM_AFAR)[look]!, GOLD[0], { glows: true });
    for (const stroke of strokes) arcs(pen, (age - stroke) / STROKE);
  },
});

/** What is heard of a stroke, `age` 0-1 of the way out: arcs to both sides, ever thinner. */
function arcs(pen: Pen, age: number) {
  const { wide, tall } = pen;
  if (age < 0 || age >= 1) return;
  const radius = (wide < FAR ? 5.5 : 2) + 5 * age;
  const color = GOLD[Math.floor(age * GOLD.length)]!;
  for (let down = -3; down <= 3; down++) {
    const up = (down * tall) / wide / radius;
    // Not over it or under it; and with gaps, more of them the further it has come.
    if (Math.abs(up) > 0.75 || (age > 0.4 && down % 2 !== 0) || (age > 0.75 && down === 0))
      continue;
    const across = Math.round(radius * Math.sqrt(1 - up * up));
    pen.mark(up < -0.45 ? '/' : up > 0.45 ? '\\' : '(', -across, down, color, true);
    pen.mark(up < -0.45 ? '\\' : up > 0.45 ? '/' : ')', across, down, color, true);
  }
}
