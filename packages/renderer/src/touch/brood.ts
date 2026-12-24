/**
 * The chickens of one yard (life/chicken-yards.ts) and what they do there (SPEC.md §4 "Animals and
 * water"): pure functions of a shared time and the yard's seed, so every visitor sees the same.
 */
import { between } from './ink';
import { sample } from '../life/exhaust';

/** One of them, as whom and at what it is drawn. */
export type Fowl = {
  who: 'rooster' | 'hen' | 'chick';
  does: 'stands' | 'walks' | 'scratches' | 'pecks' | 'sleeps' | 'crows' | 'flaps' | 'bathes';
};
/** Roosters are russet, hens brown, reddish or white, and chicks yellow: each always in its own. */
const COATS = {
  rooster: [0xc05a2c, 0xa8442a, 0x8c5a3a],
  hen: [0xb07a48, 0x9c5a34, 0xf0e8da, 0xc89a5c],
  chick: [0xffdc4c],
} as const;
export const coatOf = (who: Fowl['who'], drawSeed = 0): number =>
  COATS[who][Math.floor(sample(drawSeed, 26, 11) * COATS[who].length)]!;
/** Where one is, m east and south of the middle of its yard, the way it faces, and what it does. */
export type Perch = { x: number; y: number; faces: readonly [number, number]; does: Fowl['does'] };
/** Besides, for how long it has been there, s, and how long it still stays: less than 0 on its way. */
type Stroll = Perch & { been: number; left: number };

export const BROOD = {
  /** How many hens there are, each as often as the next. */
  hens: [0, 1, 1, 2, 2, 3],
  /** How often a hen has chicks, and from how many to how many. */
  chicks: { share: 0.25, count: [2, 4] },
  /** How far they wander from the middle of their yard, m, and how fast, m/s. */
  roam: 2.2,
  pace: 0.45,
  /** From one walk to the next, s, for the most and the least restless. */
  stay: [10, 19],
  /** What they do in between: how often each, up to 1. */
  pecks: 0.5,
  scratches: 0.72,
  /** From here on a hen bathes in the dust instead, if it is dry. */
  bathes: 0.88,
  /**
   * How closely they huddle in the rain and sleep at night, m from the middle: they are drawn larger
   * than life, and any closer the rooster would be all there is to see.
   */
  huddle: 1.2,
  /**
   * A chick is where its hen was so long ago, s, one after another, and so far to its own side of
   * her, m: any closer, it would be under her drawing.
   */
  behind: 0.9,
  aside: 0.6,
  /**
   * While she stays somewhere they stray so much further from her, m, within so many s. Where she
   * scratches she begins after so long, s, and they run to her in no time, but for the last share.
   */
  strays: { far: 1.2, takes: 2, until: 3, runs: 0.7, beside: 0.3 },
} as const;

/** Who lives in a yard: the rooster first, then the hens, then the chicks of the first hen. */
export function broodOf(seed: number): Fowl['who'][] {
  const hens = BROOD.hens[Math.floor(sample(seed, 0, 1) * BROOD.hens.length)]!;
  const [least, most] = BROOD.chicks.count;
  const chicks =
    hens && sample(seed, 0, 2) < BROOD.chicks.share
      ? least + Math.floor(sample(seed, 0, 3) * (most - least + 1))
      : 0;
  return ['rooster', ...Array<'hen'>(hens).fill('hen'), ...Array<'chick'>(chicks).fill('chick')];
}

/** The place it walks to on its `n`th walk: in its own part of the yard, mostly. */
function spot(seed: number, i: number, count: number, n: number) {
  const angle = (2 * Math.PI * (i + 1.6 * sample(seed + i, n, 4))) / count;
  const far = BROOD.roam * Math.sqrt(sample(seed + i, n, 5));
  return { x: far * Math.cos(angle), y: far * Math.sin(angle) };
}

/** The `i`th of `count` grown ones at `time`, s: it walks somewhere, stays there a while, and goes on. */
function strolls(seed: number, i: number, count: number, time: number, dry: boolean): Stroll {
  const stay = between(BROOD.stay, sample(seed, i, 6));
  const turn = time / stay + sample(seed, i, 7);
  const n = Math.floor(turn);
  const from = spot(seed, i, count, n - 1),
    to = spot(seed, i, count, n);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const long = Math.hypot(dx, dy) || 1;
  const been = (turn - n) * stay - long / BROOD.pace;
  const share = Math.min(1, 1 + (been * BROOD.pace) / long);
  const whim = sample(seed + i, n, 8);
  return {
    x: from.x + dx * share,
    y: from.y + dy * share,
    faces: [dx / long, dy / long],
    does:
      share < 1
        ? 'walks'
        : whim < BROOD.pecks
          ? 'pecks'
          : whim < BROOD.scratches && been > BROOD.strays.until
            ? 'scratches'
            : dry && i && whim > BROOD.bathes
              ? 'bathes'
              : 'stands',
    been,
    left: (n + 1 - turn) * stay,
  };
}

/** Where a chick is that follows its hen, on its own `side` of her: off by itself, or back for what she found. */
function follows({ been, left, does, ...hen }: Stroll, side: number): Perch {
  const { far, takes, until, runs, beside } = BROOD.strays;
  const back = does === 'scratches' ? Math.max(beside, 1 - (been - until) / runs) : 1;
  const off = Math.max(0, Math.min(been / takes, left / takes, back, 1));
  const [east, south] = [Math.cos(side), Math.sin(side)];
  const x = hen.x + (BROOD.aside + far * off) * east,
    y = hen.y + (BROOD.aside + far * off) * south;
  // No further out than it gets right beside her.
  const within = Math.min(1, (BROOD.roam + BROOD.aside) / Math.hypot(x, y));
  const strays = off > 0 && been < takes;
  const comes = does === 'scratches' || (off > 0 && off < 1 && !strays);
  return {
    x: x * within,
    y: y * within,
    faces: strays ? [east, south] : comes ? [-east, -south] : hen.faces,
    does: off === 1 || off === beside ? 'pecks' : off ? 'walks' : does,
  };
}

/** Where everyone of a yard's brood is; `gathered`, 0-1, is how far they have come together, to `sleep` there or wait. */
export function perches(
  seed: number,
  brood: readonly Fowl['who'][],
  time: number,
  gathered = 0,
  sleep = false,
  dry = true,
): Perch[] {
  const grown = brood.filter((who) => who !== 'chick').length;
  return brood.map((who, i) => {
    const nth = i - grown;
    const at =
      who === 'chick'
        ? follows(
            strolls(seed, 1, grown, time - BROOD.behind * (nth + 1), dry),
            2 * Math.PI * (sample(seed, 0, 9) + nth * 0.38),
          )
        : strolls(seed, i, grown, time, dry);
    if (!gathered) return at;
    // The rooster in the middle, and the chicks under their hen's wing.
    const angle =
      2 * Math.PI * (sample(seed, 0, 9) + (who === 'chick' ? 1 + nth * 0.12 : i) / grown);
    const far = who === 'rooster' ? 0 : BROOD.huddle * (who === 'chick' ? 0.6 : 1);
    const [x, y] = [far * Math.cos(angle), far * Math.sin(angle)];
    const [dx, dy] = [x - at.x, y - at.y];
    const long = Math.hypot(dx, dy) || 1;
    return {
      x: at.x + dx * gathered,
      y: at.y + dy * gathered,
      faces: gathered < 1 ? [dx / long, dy / long] : [Math.cos(9 * angle), Math.sin(9 * angle)],
      does: gathered < 1 ? 'walks' : sleep ? 'sleeps' : 'stands',
    };
  });
}
