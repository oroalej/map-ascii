/** What is heard of a branch that a storm breaks off a tree: how it comes down, and how it is dragged. */
import {
  at,
  between,
  buffer,
  type Build,
  type Curve,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
} from './dsp';
import { crackle, type Hit, knock } from './places';

/** Green wood that gives way: short and dull, with no ring to it. */
const WOOD = [
  [205, 0.02, 1],
  [390, 0.014, 0.8],
  [840, 0.007, 0.5],
  [1500, 0.004, 0.3],
] as const;

/** Leaves that brush past, over so many s: many soft touches in a band round `f`, Hz. */
function brush(
  out: Float32Array,
  [time, seconds, f]: readonly [number, number, number],
  force: Curve,
  rand: Rand,
): void {
  const n = Math.round(seconds * SOUND_RATE);
  const leaves = filter(noise(n, rand), 'band', [0, 0.8 * f, 0.5, f, 1, 0.75 * f], 0.6, false);
  const touches = swell(n, Math.round(34 * seconds), rand);
  const start = Math.floor(time * SOUND_RATE);
  for (let i = 0; i < n && start + i < out.length; i++)
    out[start + i]! += leaves[i]! * (0.25 + 1.5 * touches[i]! ** 2) * at(force, i / n);
}

export const BOUGH_SHOTS = {
  // The wood cracks and tears through, the leaves rush down, and all of it lands on the road and
  // settles, twig by twig.
  limbFall(rand, take) {
    const out = buffer(2.1);
    const cracks = nth<readonly Hit[]>(
      [
        [
          [0.01, 0.45],
          [0.1, 1],
          [0.15, 0.6],
        ],
        // At one go.
        [
          [0.01, 1],
          [0.045, 0.5],
        ],
        // It holds on by a last strip.
        [
          [0.01, 0.8],
          [0.07, 0.35],
          [0.2, 0.9],
        ],
      ],
      take,
    );
    const splinters = filter(noise(8192, rand), 'band', 1250, 0.8);
    for (const [time, level] of cracks) {
      knock(out, time, 0.8 * level, WOOD, rand, false);
      puff(out, splinters, time, 0.0015, 0.014, 1.3 * level, rand);
      crackle(out, time, 0.09, 16, [700, 2300], 0.5 * level, rand);
    }
    const last = cracks.at(-1)![0];
    brush(out, [last + 0.04, 1.05, 1100], [0, 0, 0.75, 0.75, 1, 0], rand);
    // As it is seen to (life/branches.ts `falls`).
    const lands = last + 0.98;
    strike(out, lands, 88, 0.035, 0.7, false);
    knock(out, lands + 0.01, 0.3, WOOD, rand, false);
    brush(out, [lands - 0.02, 0.75, 950], [0, 0, 0.07, 1.25, 0.35, 0.4, 1, 0], rand);
    crackle(out, lands, 0.75, 46, [800, 2600], 0.4, rand);
    return filter(out, 'low', 3600, 0.6, false);
  },

  // One pull at it: the butt grates over the road, and the leaves come sweeping after.
  limbDrag(rand, take) {
    const seconds = nth([1.25, 1.05, 1.45], take);
    const out = buffer(seconds + 0.1);
    const pull: Curve = [0, 0, 0.22, 0.9, 0.6, 0.75, 1, 0];
    brush(out, [0.01, seconds, between(rand, 820, 980)], pull, rand);
    const n = Math.round(0.8 * seconds * SOUND_RATE);
    const butt = filter(noise(n, rand), 'band', 290, 1.6, false);
    const catches = swell(n, Math.round(22 * seconds), rand);
    for (let i = 0; i < n; i++) out[i]! += 1.5 * butt[i]! * catches[i]! ** 2 * at(pull, i / n);
    crackle(out, 0.1, 0.8 * seconds, 22, [700, 2200], 0.22, rand);
    return filter(out, 'low', 3000, 0.6, false);
  },
} satisfies Record<string, Build>;
