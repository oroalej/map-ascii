/** The bell of a church that rings (`TouchScene.rings`), which swings over it when it is clicked. */
import { print } from './art';
import type { Pen, Touch } from './touches';

/** When it strikes and for how long each stroke is seen, s. */
const STROKES = { first: 0.1, apart: 0.9, count: 3, seconds: 1.4 } as const;
const LAST = STROKES.first + (STROKES.count - 1) * STROKES.apart;
const SECONDS = 3.4;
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

export const ringBell = (at: Touch['at'], key: string): Touch => ({
  at,
  key,
  seconds: SECONDS,
  layer: 'over',
  draw(pen) {
    const { age, wide } = pen;
    // It is out to one side at each stroke, and hangs still again at the end.
    const lean =
      Math.cos(((age - STROKES.first) / STROKES.apart) * Math.PI) *
      Math.min(1, (SECONDS - age) / (SECONDS - LAST));
    const look = lean > 0.35 ? 0 : lean < -0.35 ? 2 : 1;
    print(pen, (wide < FAR ? SWING : FROM_AFAR)[look]!, GOLD[0], { glows: true });
    for (let i = 0; i < STROKES.count; i++)
      arcs(pen, (age - STROKES.first - i * STROKES.apart) / STROKES.seconds);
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
