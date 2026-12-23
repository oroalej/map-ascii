import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { clamp, type Ink, type Stage } from '../stage';

/**
 * Characters from one to the next in a rank, and from one rank to the next. Every other rank stands
 * one further along, so that each head has room for the shirt of whoever is before it beside it.
 */
const PITCH = [3, 1] as const;
/** How fast they go in, m a second. */
const PACE = 20;
/** How far before the door they fall in behind each other, in characters. */
const FILE = 15;
/** Seconds they are all inside, before they come out again the way they went in. */
const INSIDE = 7;
const SHIRTS: readonly Ink[] = [0xffffff, 0xf4f0e4, 0xe4ecfa, 0xf6e8c8];
const HAIR: readonly Ink[] = [0xc88a60, 0xb07850, 0xd89a6c];
/** The shirt of a big boy, and of a small one. */
const SHIRT = ['#', '"'] as const;

type Block = SceneActOf<'muster'>['blocks'][number];
/** Where the `n`th of a block stands, in characters from its middle; the last rank isn't full. */
function standsAt({ count, abreast }: Block, n: number): readonly [number, number] {
  const rank = Math.floor(n / abreast);
  const ranks = Math.ceil(count / abreast);
  const there = Math.min(abreast, count - rank * abreast);
  return [((n % abreast) - (there - 1) / 2) * PITCH[0] + (rank & 1), (rank - (ranks - 1) / 2) * PITCH[1]]; // prettier-ignore
}

/** Each a character from so far away, but as many as there were, so the ground is white with them. */
export const muster: Act<'muster'> = (stage, act, time, seed) => {
  const { blocks, into, holds, seconds } = act;
  const door = stage.spot(into);
  const { wide, tall } = stage;
  // Out of the door they come as they went in, only backwards.
  const lap = 2 * (holds + seconds) + INSIDE;
  const now = time % lap;
  const since = (now > holds + seconds + INSIDE / 2 ? lap - now : now) - holds;
  const middles = blocks.map(({ at }) => stage.spot(at));
  // They all come from about there.
  const total = blocks.reduce((sum, { count }) => sum + count, 0);
  const [fromX, fromY] = [0, 1].map((axis) =>
    middles.reduce((sum, middle, i) => sum + (middle[axis]! * blocks[i]!.count) / total, 0),
  ) as [number, number];
  const off = Math.hypot(fromX - door[0], fromY - door[1]) || 1;
  const file = FILE * wide;
  const [wx, wy] = [door[0] + ((fromX - door[0]) / off) * file, door[1] + ((fromY - door[1]) / off) * file]; // prettier-ignore
  const farthest =
    Math.max(...blocks.map((block, i) => reachOf(stage, block, middles[i]!, [wx, wy]))) + file;
  const steps = stage.beat(5);

  blocks.forEach((block, i) => {
    const [mx, my] = middles[i]!;
    const [midCol, midRow] = [Math.floor(mx / wide), Math.floor(my / tall)];
    for (let n = 0; n < block.count; n++) {
      const own = (seed * 2048 + i * 1024 + n) & 0xffff;
      const [col, row] = standsAt(block, n);
      const [x, y] = [(midCol + Math.round(col) + 0.5) * wide, (midRow + Math.round(row) + 0.5) * tall]; // prettier-ignore
      const toFile = Math.hypot(wx - x, wy - y);
      const far = toFile + file;
      // Whoever is the nearest to the door goes first, and the last one is in as time is up.
      const arrives = seconds * (0.05 + 0.95 * clamp((far - file) / (farthest - file) + (stage.dice(own, 51) - 0.5) * 0.06)); // prettier-ignore
      const gone = clamp(((since - arrives) * PACE) / far + 1);
      if (gone >= 1) continue;
      let [atX, atY] = [x, y];
      // They are boys: one or the other never stands still.
      let hop = gone <= 0 && stage.dice(own, stage.beat(1.4, stage.dice(own, 53)) & 1023) > 0.96;
      if (gone > 0) {
        // Straight to where the file begins, and along it to the door.
        const past = far * gone - toFile;
        const share = past < 0 ? (far * gone) / toFile : past / file;
        const aside = (stage.dice(own, 54) - 0.5) * tall * 3 * (past < 0 ? share : 1 - 0.6 * share);
        [atX, atY] = past < 0 ? [x + (wx - x) * share, y + (wy - y) * share] : [wx + (door[0] - wx) * share, wy + (door[1] - wy) * share]; // prettier-ignore
        atY += aside;
        hop = ((steps + n) & 3) === 0;
      }
      const [c, r] = [Math.floor(atX / wide), Math.floor(atY / tall)];
      const shirt = SHIRTS[Math.floor(stage.dice(own, 52) * SHIRTS.length)]!;
      stage.set(c + (hop ? 1 : 0), r, 'o', HAIR[own % HAIR.length]!);
      stage.set(c, r + 1, SHIRT[block.small ? 1 : 0], shirt);
    }
  });
};

/** How far the farthest corner of a block is from the door, m. */
function reachOf(
  stage: Stage,
  { count, abreast }: Block,
  [x, y]: readonly [number, number],
  [dx, dy]: readonly [number, number],
) {
  // prettier-ignore
  const half = ((abreast - 1) / 2) * PITCH[0] * stage.wide,
    deep = ((Math.ceil(count / abreast) - 1) / 2) * PITCH[1] * stage.tall;
  return Math.hypot(Math.abs(dx - x) + half, Math.abs(dy - y) + deep);
}
