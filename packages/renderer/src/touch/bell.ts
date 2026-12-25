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

/** The wooden beam it hangs from, which turns with it. */
const TIMBER = 0xb07a4a;

/**
 * As all on the map it is seen from straight above. At rest it is round, its crown under the beam.
 * On its way out it shows beside the beam, and all the way out it lies on its side: narrow at the
 * beam, wide at its mouth, the clapper in it. Bare all round, or the strokes of the roof would run
 * into it.
 */
const REST = [
  ' ······· ',
  '··.---.··',
  '·/·.-.·\\·',
  '·|·|·|·|·',
  "·\\·'-'·/·",
  "··'---'··",
  ' ······· ',
];
const SWUNG = {
  left: ['·······', '··.-._·', '··|···`', '·o|····', '··|···.', "··'-'··", '·······'],
  right: ['·······', '·_.-.··', "'···|··", '····|o·', '.···|··', "··'-'··", '·······'],
};
const BEAM = ['·#·', '·#·', '·#·', '·#·', '·#·'];
/** From how far out it lies beside the beam, and from how far on its side, 0-1. */
const BESIDE = 0.25;
const ON_ITS_SIDE = 0.7;
const FROM_AFAR = ['O··', '·O·', '··O'];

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
export const raisedRows = (tall: number) => Math.round(Math.min(RAISED.rows, RAISED.meters / tall));

/** Its bubble as it begins to ring, s, and how many characters over the bell. */
const BUBBLE = { seconds: 2.6, up: 4 } as const;

/** The bell over a church, struck so many s from now; `tall`, m a character, puts it clear of its name. */
export const ringBell = (
  at: Touch['at'],
  key: string,
  strokes: readonly number[] = CLICKED,
  tall?: number,
): Touch => {
  const seconds = strokes.at(-1)! + RESTS;
  const from = Math.max(0, strokes[0]!);
  const up = BUBBLE.up + (tall ? raisedRows(tall) : 0);
  const to = Math.min(from + BUBBLE.seconds, seconds - 0.1);
  return {
    ...{ at, key, seconds, layer: 'over' },
    bubble: { mood: 'bell', from, to, up, sign: true, wordless: true },
    draw(under) {
      const { age, wide } = under;
      const raised = tall ? raisedRows(under.tall) : 0;
      const pen: Pen = {
        ...under,
        mark: (glyph, across, down, ...how) => under.mark(glyph, across, down - raised, ...how),
      };
      drawBell(pen, leanOf(age, strokes), wide < FAR);
      for (const stroke of strokes) arcs(pen, (age - stroke) / STROKE);
    },
  };
};

function drawBell(pen: Pen, lean: number, near: boolean) {
  const [out, side] = [Math.abs(lean), Math.sign(lean)];
  const glows = true;
  if (!near) {
    print(pen, [FROM_AFAR[out > 0.35 ? 1 - side : 1]!], GOLD[0], { glows });
    return;
  }
  print(pen, BEAM, TIMBER);
  if (out > ON_ITS_SIDE)
    print(pen, side > 0 ? SWUNG.left : SWUNG.right, GOLD[0], { across: -4 * side, glows });
  else print(pen, REST, GOLD[0], { across: out > BESIDE ? -2 * side : 0, glows });
  // It turns over the bell.
  print(pen, ['#', '#', '#', '#', '#'], TIMBER);
}

/** What is heard of a stroke, `age` 0-1 of the way out: arcs to both sides, ever thinner. */
function arcs(pen: Pen, age: number) {
  const { wide, tall } = pen;
  if (age < 0 || age >= 1) return;
  const radius = (wide < FAR ? 7.5 : 2) + 5 * age;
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
