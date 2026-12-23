/**
 * The chickens of one yard (life/chicken-yards.ts) and what they do there (SPEC.md §4 "Animals and
 * water"): pure functions of a shared time and the yard's seed, so every visitor sees the same.
 */
import { between } from './ink';
import { sample } from '../life/exhaust';

/** One of them, as whom and at what it is drawn. */
export type Fowl = {
  who: 'rooster' | 'hen' | 'chick';
  does: 'stands' | 'walks' | 'scratches' | 'pecks' | 'sleeps' | 'crows';
};
/** Where one is, m east and south of the middle of its yard, the way it faces, and what it does. */
export type Perch = { x: number; y: number; faces: readonly [number, number]; does: Fowl['does'] };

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
function strolls(seed: number, i: number, count: number, time: number): Perch {
  const turn = time / between(BROOD.stay, sample(seed, i, 6)) + sample(seed, i, 7);
  const n = Math.floor(turn);
  const from = spot(seed, i, count, n - 1),
    to = spot(seed, i, count, n);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const long = Math.hypot(dx, dy) || 1;
  const walked = (turn - n) * between(BROOD.stay, sample(seed, i, 6)) * BROOD.pace;
  const share = Math.min(1, walked / long);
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
          : whim < BROOD.scratches
            ? 'scratches'
            : 'stands',
  };
}

/** Where everyone of a yard's brood is; `gathered`, 0-1, is how far they have come together, to `sleep` there or wait. */
export function perches(
  seed: number,
  brood: readonly Fowl['who'][],
  time: number,
  gathered = 0,
  sleep = false,
): Perch[] {
  const grown = brood.filter((who) => who !== 'chick').length;
  return brood.map((who, i) => {
    const nth = i - grown;
    const at = who === 'chick' ? strolls(seed, 1, grown, time - BROOD.behind * (nth + 1)) : strolls(seed, i, grown, time); // prettier-ignore
    if (who === 'chick') {
      const side = 2 * Math.PI * (sample(seed, 0, 9) + nth * 0.38);
      at.x += BROOD.aside * Math.cos(side);
      at.y += BROOD.aside * Math.sin(side);
    }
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
