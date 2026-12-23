/**
 * What water hyacinths look like from straight above (wildlife/hyacinths.ts): a floating crowd of
 * rosettes, each a few round glossy leaves that lie flat around their middle. They catch the light at
 * the upper left and go dark toward the water at the lower right, and in some of them stand pale
 * violet flowers with a yellow eye.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { faded } from '../touch/ink';
import type { Pen } from '../touch/touches';

/** A few rosettes, a patch of them, or a whole mat. */
export type Kind = 0 | 1 | 2;
/** How many shapes each kind has, and how many ways each may lie. */
export const SHAPES = 6;
export const TURNS = 16;
/** The greens of the leaves: fresher than the trees', and cooler than the grass on the banks. */
export const GREENS = [0x5fc04a, 0x76c645, 0x4ab558, 0x69bf4f] as const;
export const FLOWER = 0xcdb6ff,
  EYE = 0xffd84a;
const FOAM = 0xcfeaf6;

/** How many times as high as wide a character is (ascii.ts), near enough to draw by. */
const ASPECT = 1.66;
/**
 * How much longer than broad each kind is, how uneven its rim, and how far its rosettes are from each
 * other, in half its length; and how many flowers each of its shapes has.
 */
const KINDS = [
  { long: 1.1, rough: 0.1, rosette: 0.8, flowers: [0, 1, 0, 0, 0, 0] },
  { long: 1.18, rough: 0.12, rosette: 0.5, flowers: [0, 2, 0, 1, 0, 0] },
  { long: 1.35, rough: 0.14, rosette: 0.27, flowers: [3, 0, 5, 2, 0, 4] },
] as const;
/** Up to how many characters long they are drawn by hand, below; there it is all one how they lie. */
const BY_HAND = 4;

type Spot = { x: number; y: number };
/** All in half its length: how far its rim is, by the way there, and where its rosettes and flowers are. */
type Shape = {
  rim: (way: number) => number;
  rosettes: readonly Spot[];
  flowers: readonly Spot[];
};
const shapes = new Map<number, Shape>();
function shapeOf(kind: Kind, shape: number): Shape {
  const key = kind * SHAPES + shape;
  const known = shapes.get(key);
  if (known) return known;
  const { long, rough, rosette, flowers: many } = KINDS[kind];
  const dice = (i: number, tag: number) => sample(0x3f1d * (key + 1), i, 300 + tag);
  // An oval with a few bulges.
  const waves = [2, 3, 5].map((n, i) => [n, 2 * Math.PI * dice(i, 1), rough * (1 - 0.25 * i)]);
  const uneven = (way: number) =>
    waves.reduce((far, [n, at, by]) => far * (1 + by! * Math.cos(n! * way + at!)), 1) /
    Math.hypot(Math.cos(way), Math.sin(way) * long * long);
  let most = 0;
  for (let i = 0; i < 48; i++) most = Math.max(most, uneven((i * Math.PI) / 24));
  const rim = (way: number) => uneven(way) / most;
  const inside = ({ x, y }: Spot, share: number) =>
    Math.hypot(x, y) < share * rim(Math.atan2(y, x));
  // Packed like the cells of a comb, each a little off its place.
  const rosettes: Spot[] = [];
  const reach = Math.ceil(1.2 / rosette);
  for (let row = -reach; row <= reach; row++)
    for (let col = -reach; col <= reach; col++) {
      const n = (row + reach) * 32 + col + reach;
      const at = {
        x: (col + (row & 1) / 2 + 0.4 * (dice(n, 2) - 0.5)) * rosette,
        y: (row + 0.4 * (dice(n, 3) - 0.5)) * rosette * 0.87,
      };
      if (inside(at, 1.05)) rosettes.push(at);
    }
  // They flower here and there, but not at the rim.
  const flowers: Spot[] = [];
  const bloom = rosettes
    .map((at, i) => ({ at, rank: dice(i, 4) }))
    .filter(({ at }) => inside(at, 0.72))
    .sort((a, b) => a.rank - b.rank);
  for (const { at } of bloom)
    if (flowers.length < many[shape]! && flowers.every(({ x, y }) => Math.hypot(at.x - x, at.y - y) > 0.36)) flowers.push(at); // prettier-ignore
  const made = { rim, rosettes, flowers };
  shapes.set(key, made);
  return made;
}

/** By how many characters long they are, less two: six shapes, each twice as it bobs. */
const SMALL: readonly (readonly (readonly [Art, Art])[])[] = [
  [
    [[['8%', 'ld']], [['&%', 'ld']]],
    [[['&8', 'lp']], [['8&', 'lp']]],
    [[['8&', 'ld']], [['&&', 'ld']]],
    [[['&%', 'pd']], [['8%', 'pd']]],
    [[['(8', 'pl']], [['(&', 'pl']]],
    [[['&)', 'ld']], [['8)', 'ld']]],
  ],
  [
    [[['(8.', 'pld'], ["'&%", 'dpd']], [['.8&', 'plp'], ["'%)", 'ddd']]],
    [[[',8&', 'plp'], ['(*%', 'pad']], [['(8&', 'plp'], ["'*%", 'dad']]],
    [[['8&)', 'lpd'], ["&%'", 'pdd']], [['8&.', 'lpd'], ['(%%', 'pdd']]],
    [[[' 8&', ' lp'], ['(&%', 'ppd']], [['.8&', 'plp'], ['(%%', 'ppd']]],
    [[['88.', 'lpd'], ['(&%', 'ppd']], [['(8&', 'plp'], [' &%', ' pd']]],
    [[[',&8', 'ppl'], ["&%'", 'pdd']], [['(&8', 'ppl'], ["&%)", 'pdd']]],
  ],
  [
    [[[' 8&.', ' lpd'], ['(8&%', 'plpd'], [" '%'", ' ddd']], [[' .8&', ' plp'], ['(8&%', 'plpd'], [" (%'", ' ddd']]],
    [[['.8& ', 'plp '], ['8&*%', 'lpad'], ["'%% ", 'ddd ']], [['(8& ', 'plp '], ['8&*%', 'lpad'], [" %%'", ' ddd']]],
    [[[' ,8.', ' pld'], ['88&%', 'llpd'], ["(%%'", 'dddd']], [[' (8&', ' plp'], ['8&&%', 'lppd'], ["'%) ", 'ddd ']]],
    [[['(88.', 'pllp'], [' &&%', ' ppd'], ["  '%", '  dd']], [[' 88&', ' llp'], ['(&%%', 'ppdd'], ["  ')", '  dd']]],
    [[[' ,. ', ' pp '], ['(88&', 'pllp'], ['(&%%', 'ppdd']], [['    ', '    '], ['(88&', 'pllp'], ['(&%%', 'ppdd'], ["  ' ", '  d ']]],
    [[['.8& ', 'plp '], ['(&8&', 'pplp'], [" '%%", ' ddd']], [[' 8&.', ' lpd'], ['(8&%', 'plpd'], [" (%'", ' ddd']]],
  ],
]; // prettier-ignore

export type ClumpArt = {
  kind: Kind;
  shape: number;
  /** How many characters long it is. */
  cols: number;
  /** Which way it lies, of `TURNS`; and which of two ways the water has it as it bobs. */
  turn: number;
  step: number;
};
/** One, as drawings/stamps.ts takes it: `l` in the light, `d` turned from it, `a` and `c` its flowers. */
export function clumpArt({ kind, shape, cols, turn, step }: ClumpArt): Art {
  if (cols < 2) return [[step ? '%' : '&', 'p']];
  if (cols <= BY_HAND) return SMALL[cols - 2]![shape]![step]!;
  const { rim, rosettes, flowers } = shapeOf(kind, shape);
  const { rosette } = KINDS[kind];
  const way = (2 * Math.PI * turn) / TURNS;
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  /** Characters in its half length; and how far a bob takes it, a third of one. */
  const per = cols / 2,
    bob = step * (0.35 / per);
  const [wide, rows] = [cols + 2, Math.round((cols + 1.2) / ASPECT)];
  const xOf = (col: number) => (col + 0.5 - wide / 2) / per,
    yOf = (row: number) => ((row + 0.5 - rows / 2) * ASPECT) / per;
  /** A place of it before it was turned, from one on the screen. */
  const back = (x: number, y: number): Spot => {
    const [dx, dy] = [x - bob, y - 0.6 * bob];
    return { x: dx * cos + dy * sin, y: dy * cos - dx * sin };
  };
  /** How much of a character it covers, 0-1. */
  const covered = Array.from({ length: rows * wide }, (_, i) => {
    let of9 = 0;
    for (let k = 0; k < 9; k++) {
      const [dx, dy] = [((k % 3) - 1) / 3, (Math.floor(k / 3) - 1) / 3];
      const { x, y } = back(xOf((i % wide) + dx), yOf(Math.floor(i / wide) + dy));
      if (Math.hypot(x, y) < rim(Math.atan2(y, x))) of9++;
    }
    return of9 / 9;
  });
  const none = (col: number, row: number) =>
    col < 0 || row < 0 || col >= wide || row >= rows || covered[row * wide + col]! < 0.3;
  /** Its character and what it is, where some of it is. */
  const leafAt = (col: number, row: number): readonly [string, string] => {
    if (none(col, row)) return [' ', ' '];
    const [x, y] = [xOf(col), yOf(row)];
    const at = back(x, y);
    let [dx, dy, near] = [0, 0, Infinity];
    for (const one of rosettes) {
      const [ex, ey] = [at.x - one.x, at.y - one.y];
      const far = Math.hypot(ex, ey);
      if (far < near) [dx, dy, near] = [ex * cos - ey * sin, ex * sin + ey * cos, far];
    }
    // Each rosette has its own light and shade, and so has the whole of it.
    const light = -(0.66 * dx + 0.88 * dy) / rosette - 0.3 * x - 0.41 * y;
    const [left, right] = [none(col - 1, row), none(col + 1, row)];
    const above = none(col, row - 1);
    if (covered[row * wide + col]! < 0.58 && (left || right || above || none(col, row + 1))) {
      // The rim is loose: a leaf is missing here and there.
      if (left === right && sample(shape * 8 + kind, row * 32 + col, 305) < 0.3) return [' ', ' '];
      const glyph = left !== right ? (left ? '(' : ')') : above ? (x < 0 ? ',' : '.') : "'";
      return [glyph, light > 0.15 ? 'p' : 'd'];
    }
    // Between two of them the water shows, once there is room for that.
    if (cols > 11 && near > 0.52 * rosette && light < -0.3) return [':', 'd'];
    return light > 0.22 ? ['8', 'l'] : light < -0.22 ? ['%', 'd'] : ['&', 'p'];
  };
  const cells = Array.from({ length: rows * wide }, (_, i) =>
    leafAt(i % wide, Math.floor(i / wide)),
  );
  for (const { x, y } of flowers) {
    const col = Math.floor((x * cos - y * sin + bob) * per + wide / 2),
      row = Math.floor(((x * sin + y * cos + 0.6 * bob) * per) / ASPECT + rows / 2);
    const i = row * wide + col;
    if (!cells[i]) continue;
    cells[i] = ['*', 'a'];
    // Its eye, once there is room for it.
    if (cols > 8 && col + 1 < wide && cells[i + 1]![1] !== ' ') cells[i + 1] = ['.', 'c'];
  }
  return Array.from({ length: rows }, (_, row) => {
    const line = cells.slice(row * wide, (row + 1) * wide);
    return [line.map(([glyph]) => glyph).join(''), line.map(([, role]) => role).join('')] as const;
  });
}

/** What of a clump is seen (wildlife/hyacinth-drift.ts `Clump`). */
export type Floating = Spot & {
  seed: number;
  kind: Kind;
  size: number;
  vx: number;
  vy: number;
  /** The way the water goes, a step of one meter. */
  flow: Spot;
  way: number;
  bobs: number;
  grown: number;
  torn: (Spot & { since: number }) | undefined;
};
/**
 * The water that trails after one that is pushed: from what speed through it, m/s, and up to how many
 * m a character it can be told; and the leaves that come off a mat then, where to, m, and for how
 * long, s.
 */
const TRAIL = { from: 0.45, wide: 1.2, glyphs: ['~', '~', '.'] } as const;
export const TORN = {
  seconds: 9,
  to: [[-1.1, 0.5], [0.4, -1.2], [1.3, 0.9]],
  glyphs: ['%', '&', ','],
} as const; // prettier-ignore

/** One where it is, on the water. */
export function drawClump(pen: Pen, clump: Floating, clock: number) {
  const { seed, kind, size, grown, flow, torn } = clump;
  const { wide, tall } = pen;
  const cols = Math.max(1, Math.round((size * grown) / wide));
  const turns = Math.round((clump.way / (2 * Math.PI)) * TURNS);
  const look: ClumpArt = {
    kind,
    shape: seed % SHAPES,
    cols,
    turn: cols > BY_HAND ? ((turns % TURNS) + TURNS) % TURNS : 0,
    step: Math.floor(clump.bobs) & 1,
  };
  const green = GREENS[(seed >>> 8) % GREENS.length]!;
  const key = `hyacinth/${kind}/${look.shape}/${cols}/${look.turn}/${look.step}`;
  pen.art({ key, art: () => clumpArt(look) }, 0, 0, [green, FLOWER, EYE]);

  // How it goes through the water, not along with it.
  const [dx, dy] = [clump.vx - 0.45 * flow.x, clump.vy - 0.45 * flow.y];
  const speed = Math.hypot(dx, dy);
  if (speed > TRAIL.from && wide < TRAIL.wide) {
    const [x, y] = [-dx / speed, -dy / speed];
    // As far as the next character is that way.
    const next = 1 / Math.max(Math.abs(x) / wide, Math.abs(y) / tall);
    TRAIL.glyphs.forEach((glyph, i) => {
      if (i === 2 && speed < 2 * TRAIL.from) return;
      const far = size / 2 + next * (0.9 + i);
      pen.mark(glyph, (x * far) / wide, (y * far) / tall, faded(FOAM, i));
    });
  }
  const age = torn ? clock - torn.since : Infinity;
  if (torn && age < TORN.seconds && wide < 0.8)
    TORN.to.forEach(([east, south], i) => {
      // They spread at first, and then only drift.
      const off = 1.6 * (1 - Math.exp(-0.7 * age));
      const x = torn.x + east * off + flow.x * 0.38 * age - clump.x,
        y = torn.y + south * off + flow.y * 0.38 * age - clump.y;
      if (Math.hypot(x, y) < size / 2 + 0.3) return;
      pen.mark(TORN.glyphs[i]!, x / wide, y / tall, faded(green, age > 0.7 * TORN.seconds ? 2 : 1));
    });
}
