/**
 * A branch a storm broke off (life/branches.ts), from straight above, in characters: a woody stem that
 * forks into twigs, and leaves about them. Like a craft it is drawn at its real size and turned the way
 * it lies. What there is of it is fixed to it, in meters, so it stays the same branch as it turns, comes
 * nearer or dries: its leaves only grow fewer.
 */
import { sample } from '../life/random';
import type { FallenBranch } from '../life/branches';
import { artStamp, type Art, type Stamp } from './stamps';

export const BRANCH = {
  /** The leaves of a fresh one, in the light and turned from it, and of a dry one; its bark. */
  leaves: 0x7fc24b,
  dry: 0xa07c42,
  young: 0xc3dc58,
  dead: 0xcf9f52,
  bark: 0xb58a5c,
  /** How many characters long it is where its twigs are drawn too. */
  near: 14,
  /** Into how many steps its withering is drawn; and by when where it broke is as gray as the rest, 0-1. */
  steps: 8,
  weathers: 0.6,
  /** From when on what is left of it goes, 0-1, in steps so long: one character after the other, and paler. */
  fades: 0.92,
  goes: 0.01,
  pales: 0.6,
  /** From how far along its stem the first twig grows, as a share, and how many there are. */
  forks: 0.3,
  twigs: [4, 6],
  /** Radians between a twig and the stem. */
  spread: [0.5, 0.95],
  /** How many leaves there are to a square meter of one, and how far they reach from their twig, m. */
  leaf: { perM2: 26, reach: 0.34 },
} as const;

type Point = readonly [x: number, y: number];
/** A twig, from where to where, and where it has leaves, as shares of it. */
type Twig = { from: Point; to: Point; bare: number };
type Plan = { twigs: Twig[]; leaves: { at: Point; rank: number; young: boolean }[] };

const along = ({ from, to }: Twig, share: number): Point => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
];

/** A branch as it is, in meters: its stem along x, its butt at the left, and round its middle. */
export function branchPlan({
  seed,
  length,
  width,
}: Pick<FallenBranch, 'seed' | 'length' | 'width'>): Plan {
  const dice = (k: number, tag: number) => sample(seed, k, tag);
  const span = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;
  // Its stem bends a little on its way.
  const bend = (dice(0, 141) - 0.5) * 0.3 * width;
  const [butt, fork, tip]: Point[] = [
    [-length / 2, 0],
    [length * (BRANCH.forks - 0.5 + 0.15), bend],
    [length * 0.47, -bend / 2],
  ];
  const twigs: Twig[] = [
    { from: butt!, to: fork!, bare: 1 },
    { from: fork!, to: tip!, bare: 0.35 },
  ];
  const count = Math.round(span(BRANCH.twigs, dice(1, 141)));
  const first = dice(2, 141) < 0.5 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const from = along(twigs[1]!, (i + 0.3 * dice(i, 142)) / count);
    const side = i % 2 ? -first : first;
    const turn = side * span(BRANCH.spread, dice(i, 143));
    // The longest are in the middle, and none is wider than all of it.
    const far = (width / 2 / Math.abs(Math.sin(turn))) * (0.75 + 0.25 * dice(i, 144));
    const most = Math.min(far, 0.47 * length - from[0] + 0.1);
    twigs.push({
      from,
      to: [from[0] + Math.cos(turn) * most, from[1] + Math.sin(turn) * most],
      bare: 0.4,
    });
  }
  const leaves: Plan['leaves'] = [];
  const all = Math.round(BRANCH.leaf.perM2 * length * width * 0.85);
  for (let i = 0; i < all; i++) {
    const twig = twigs[1 + (i % (twigs.length - 1))]!;
    const at = along(twig, twig.bare * 0.6 + (1.08 - twig.bare * 0.6) * dice(i, 145) ** 0.8);
    const [turn, far] = [2 * Math.PI * dice(i, 146), BRANCH.leaf.reach * Math.sqrt(dice(i, 147))];
    leaves.push({
      at: [at[0] + Math.cos(turn) * far, at[1] + Math.sin(turn) * far],
      rank: dice(i, 148),
      young: dice(i, 149) < 0.25,
    });
  }
  return { twigs, leaves };
}

/** A step from one character to the next. */
const stepOf = (across: number, down: number) =>
  !down ? '-' : !across ? '|' : across * down < 0 ? '/' : '\\';

/** How much of what was left of it is gone by then, 0-1. */
const goneBy = (withered: number) => Math.max(0, withered - BRANCH.fades) / (1 - BRANCH.fades);
/** How far it has withered, in steps: a drawing for each. */
export const witheredIn = (withered: number) => {
  const step = withered < BRANCH.fades ? 1 / BRANCH.steps : BRANCH.goes;
  return Math.floor(withered / step + 1e-6) * step;
};

/**
 * It in characters that cover `wide` by `tall` m each, its twigs `angle` radians clockwise from facing
 * right. `withered` (0-1) of its leaves have dried by now, and most of those have gone.
 */
export const branchStamp = (...given: Parameters<typeof branchArt>): Stamp =>
  artStamp(branchArt(...given));
/** The same as rows of characters. */
export function branchArt(
  branch: Pick<FallenBranch, 'seed' | 'length' | 'width'>,
  angle: number,
  [wide, tall]: readonly [number, number],
  withered = 0,
): Art {
  const { twigs, leaves } = branchPlan(branch);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const { length, width } = branch;
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  // An odd number each way, so that its middle stays where it is as it turns.
  const odd = (far: number) => 2 * Math.round(far / 2 - 0.25) + 1;
  const cols = odd((ax * length + ay * width) / wide + 0.6),
    rows = odd((ay * length + ax * width) / tall + 0.6);
  const cell = ([x, y]: Point): [number, number] => [
    Math.floor((x * cos - y * sin) / wide + cols / 2),
    Math.floor((x * sin + y * cos) / tall + rows / 2),
  ];
  const inside = (col: number, row: number) => col >= 0 && row >= 0 && col < cols && row < rows;
  const marks = Array.from({ length: rows }, () => Array<string>(cols).fill(' '));
  const roles = Array.from({ length: rows }, () => Array<string>(cols).fill(' '));

  /** Draws a twig up to so much of it, a character for each step of its longer way. */
  const wood = (twig: Twig, until: number, role: string, thick = false) => {
    const path: [number, number][] = [];
    const [from, to] = [cell(twig.from), cell(along(twig, until))];
    const steps = Math.max(1, Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
    for (let i = 0; i <= steps; i++) {
      const next = cell(along(twig, (until * i) / steps));
      const last = path.at(-1);
      if (last?.[0] !== next[0] || last[1] !== next[1]) path.push(next);
    }
    // Halfway between two ways it leans all along; else only where it goes on to the next row or column.
    const [across, down] = [to[0] - from[0], to[1] - from[1]];
    const steep = Math.abs(down) / Math.abs(across);
    const leans = steep > 0.4 && steep < 2.5;
    path.forEach(([col, row], i) => {
      if (!inside(col, row)) return;
      const [a, b] =
        path.length > 1
          ? [path[i && i - 1]!, path[i || 1]!]
          : [
              [0, 0],
              [cos, sin],
            ];
      const step = leans
        ? stepOf(across, down)
        : stepOf(Math.round(b[0]! - a[0]!), Math.round(b[1]! - a[1]!));
      marks[row]![col] = thick && step === '-' ? '=' : step;
      // Where it broke, its wood is still pale for a while.
      roles[row]![col] = thick && !i && withered < BRANCH.weathers ? 'h' : role;
    });
  };

  // The leaves of each character: how many there are, and which way of the middle they are.
  // Far out they close up, and hide the twigs.
  const near = length / wide > BRANCH.near;
  const full = BRANCH.leaf.perM2 * wide * tall * (near ? 1 : 0.8);
  const left = 1 - 1.4 * Math.max(0, withered - 0.35);
  const heaps = new Map<number, { count: number; young: number }>();
  for (const { at, rank, young } of leaves) {
    if (rank > left) continue;
    const [col, row] = cell(at);
    if (!inside(col, row)) continue;
    const key = row * cols + col;
    const heap = heaps.get(key) ?? { count: 0, young: 0 };
    heap.count++;
    heap.young += Number(young);
    heaps.set(key, heap);
  }
  const taken = (col: number, row: number) => heaps.has(row * cols + col);
  for (const [key, { count, young }] of heaps) {
    const [col, row] = [key % cols, Math.floor(key / cols)];
    const share = count / full;
    // A single leaf or two leave the ground to be seen.
    if (share < 0.25 && full > 4) continue;
    marks[row]![col] = share > 1.5 ? '%' : share > 0.9 ? '&' : share > 0.5 ? '"' : ',';
    const [up, down] = [!taken(col, row - 1), !taken(col, row + 1)];
    roles[row]![col] = young / count > 0.4 ? 'c' : up && !down ? 'l' : down && !up ? 'd' : 'p';
  }

  // The twigs show between the leaves, further out the fewer are left.
  const [stem, spine, ...sides] = twigs;
  const bare = (until: number) => until + (1 - until) * Math.max(0, withered - 0.3) * 1.2;
  if (near) for (const twig of sides) wood(twig, Math.min(1, bare(0.45)), 'u');
  wood(spine!, Math.min(1, bare(near ? 0.4 : 0.1)), 'a');
  wood(stem!, 1, 'a', true);
  // In the end the ground is to be seen again, here and there first.
  const gone = goneBy(withered);
  if (gone)
    for (const [row, line] of roles.entries())
      line.forEach((_, col) => {
        if (sample(branch.seed, row * cols + col, 153) < gone) line[col] = marks[row]![col] = ' ';
      });
  return marks.map((line, row) => [line.join(''), roles[row]!.join('')] as const);
}

/** Two colors mixed, `share` 0-1 of the way to the second. */
export const mixed = (from: number, to: number, share: number) =>
  [16, 8, 0].reduce((all, bits) => {
    const [a, b] = [(from >> bits) & 255, (to >> bits) & 255];
    return all | (Math.round(a + (b - a) * share) << bits);
  }, 0);
/** What its leaves are drawn in, its bark, and its youngest leaves. */
export function branchColors(withered: number): readonly [number, number, number] {
  const dried = Math.min(1, withered / 0.6);
  const { leaves, dry, young, dead, bark, pales } = BRANCH;
  const gone = pales * goneBy(withered);
  return [mixed(mixed(leaves, dry, dried), 0, gone), mixed(bark, 0, gone), mixed(mixed(young, dead, dried), 0, gone)]; // prettier-ignore
}
