/**
 * What water hyacinths look like from straight above (wildlife/hyacinths.ts): a floating crowd of
 * rosettes, each a few round glossy leaves that lie flat around their middle. They catch the light at
 * the upper left and go dark toward the water at the lower right, and in some of them stand pale
 * violet flowers with a yellow eye.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { between, faded } from '../touch/ink';
import type { Pen } from '../touch/touches';
import { stepOf, type Swell } from './hyacinth-swell';

/** A few rosettes, a patch of them, or a whole mat. */
export type Kind = 0 | 1 | 2;
/** How many shapes each kind has. */
export const SHAPES = 6;
/** The greens of the leaves: fresher than the trees', and cooler than the grass on the banks. */
const GREENS = [0x3f9a3c, 0x55a336, 0x2f9446, 0x4a9c3f] as const;
const FLOWER = 0xa678ff;
const FOAM = 0xcfeaf6;

/** How many times as high as wide a character is (ascii.ts), near enough to draw by. */
const ASPECT = 1.66;
/**
 * How much longer than broad each kind is, how uneven its rim, and how far its rosettes are from each
 * other, in half its length; and how many flowers each of its shapes has.
 */
const KINDS = [
  { long: 1.1, rough: 0.1, rosette: 0.8, flowers: [0, 1, 0, 0, 0, 0] },
  { long: 1.18, rough: 0.12, rosette: 0.5, flowers: [0, 1, 0, 1, 0, 0] },
  { long: 1.35, rough: 0.14, rosette: 0.27, flowers: [2, 0, 3, 1, 0, 2] },
] as const;
/** Up to how many characters long they are drawn by hand, below; there it is all one how they lie. */
const BY_HAND = 4;
/** How many ways one of so many characters may lie: as it turns its ends go half a one at a time. */
export const turnsOf = (cols: number) => (cols > BY_HAND ? 6 * cols : 1);
/** How much of a character is covered where a leaf of its rim shows, and where it is all leaves. */
const RIM = [0.22, 0.5] as const;
/** A flower to so many characters of its length, at most: more of them hide the leaves. */
const FEW = 5;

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

/** By how many characters long they are, less one: six shapes, too small to be told by rule. */
const SMALL: readonly (readonly Art[])[] = [
  [[['&', 'p']], [['&', 'l']], [['%', 'p']], [['&', 'p']], [['&', 'l']], [['%', 'p']]],
  [
    [['&%', 'ld']], [['&&', 'lp']], [['%&', 'lp']], [['&%', 'pd']], [['&&', 'ld']], [['%&', 'pd']],
  ],
  [
    [['(&,', 'plp'], ["'%&", 'dpd']],
    [[',&&', 'plp'], ['(*%', 'pad']],
    [['&&)', 'lpd'], ["%%'", 'pdd']],
    [['.&&', 'plp'], ['(%%', 'ppd']],
    [['&&.', 'lpp'], ['(&%', 'ppd']],
    [[',&&', 'ppl'], ["&%'", 'pdd']],
  ],
  [
    [[' &&.', ' lpd'], ['(&&%', 'plpd'], [" '%'", ' ddd']],
    [['.&& ', 'plp '], ['&&*%', 'lpad'], ["'%% ", 'ddd ']],
    [[' ,&.', ' pld'], ['&&&%', 'llpd'], ["(%%'", 'dddd']],
    [['(&&.', 'pllp'], [' &&%', ' ppd'], ["  '%", '  dd']],
    [[' ,, ', ' pp '], ['(&&&', 'pllp'], ['(&%%', 'ppdd']],
    [['.&& ', 'plp '], ['(&&&', 'pplp'], [" '%%", ' ddd']],
  ],
]; // prettier-ignore

type ClumpArt = {
  kind: Kind;
  shape: number;
  /** How many characters long it is. */
  cols: number;
  /** Which way it lies, of `turnsOf`; and which of two ways the water has it as it bobs. */
  turn: number;
  step: number;
};
/** One, as drawings/stamps.ts takes it: `l` in the light, `d` turned from it, and `a` its flowers. */
export function clumpArt({ kind, shape, cols, turn, step }: ClumpArt): Art {
  if (cols <= BY_HAND) return SMALL[Math.max(1, cols) - 1]![shape]!;
  const { rim, rosettes, flowers } = shapeOf(kind, shape);
  const { rosette } = KINDS[kind];
  const way = (2 * Math.PI * turn) / turnsOf(cols);
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  /** Characters in its half length. */
  const per = cols / 2;
  const [wide, rows] = [cols + 2, Math.round(cols / ASPECT) + 2];
  const xOf = (col: number) => (col + 0.5 - wide / 2) / per,
    yOf = (row: number) => ((row + 0.5 - rows / 2) * ASPECT) / per;
  /** How much of a character it covers, 0-1, by how far its middle is from the rim. */
  const covered = new Float32Array(rows * wide);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < wide; col++) {
      const [x, y] = [xOf(col), yOf(row)];
      const far = Math.sqrt(x * x + y * y) || 1e-6;
      const past = (far - rim(Math.atan2(y, x) - way)) * per;
      const across = (Math.abs(x) + ASPECT * Math.abs(y)) / far;
      covered[row * wide + col] = 0.5 - past / across;
    }
  const full = (col: number, row: number) =>
    col >= 0 && row >= 0 && col < wide && row < rows && covered[row * wide + col]! >= RIM[1];
  /** Each rosette has a light and a shade of its own, once there is room for them. */
  const room = Math.min(1, Math.max(0, rosette * per - 0.9));
  /** Its places as they are on the screen. */
  const asItLies = ({ x, y }: Spot): Spot => ({ x: x * cos - y * sin, y: x * sin + y * cos });
  const turned = rosettes.map(asItLies);
  /** Its character and what it is, where some of it is. */
  const leafAt = (col: number, row: number): readonly [string, string] => {
    const [x, y] = [xOf(col), yOf(row)];
    const light = -0.42 * x - 0.56 * y;
    if (!full(col, row)) {
      if (covered[row * wide + col]! < RIM[0]) return [' ', ' '];
      // The leaves at the rim hang on those further in, or they would lie about by themselves.
      const tone = light > 0 ? 'p' : 'd';
      if (full(col + 1, row)) return ['(', tone];
      if (full(col - 1, row)) return [')', tone];
      if (covered[row * wide + col]! < RIM[0] + 0.1) return [' ', ' '];
      if (full(col, row + 1)) return [x < 0 ? ',' : '.', tone];
      return full(col, row - 1) ? ["'", tone] : [' ', ' '];
    }
    let [dx, dy, near] = [0, 0, Infinity];
    if (room)
      for (const one of turned) {
        const ex = x - one.x,
          ey = y - one.y;
        const far = ex * ex + ey * ey;
        if (far >= near) continue;
        dx = ex;
        dy = ey;
        near = far;
      }
    const own = light - (room * (0.6 * dx + 0.8 * dy)) / rosette;
    // As it bobs, other leaves catch the light.
    const gleam = sample(shape * 8 + kind, row * 64 + col, 306 + step) < 0.12 ? 0.3 : 0;
    const lit = own + gleam;
    const tone = lit > 0.2 ? 'l' : lit > -0.22 ? 'p' : 'd';
    return [tone === 'd' ? '%' : '&', tone];
  };
  const cells = Array.from({ length: rows * wide }, (_, i) =>
    leafAt(i % wide, Math.floor(i / wide)),
  );
  for (const { x, y } of flowers.slice(0, Math.ceil(cols / FEW)).map(asItLies)) {
    const col = Math.floor(x * per + wide / 2),
      row = Math.floor((y * per) / ASPECT + rows / 2);
    if (!full(col, row)) continue;
    cells[row * wide + col] = ['*', 'a'];
    // More of the spike, once there is room for it.
    if (cols > 16 && full(col + 1, row)) cells[row * wide + col + 1] = ['*', 'a'];
  }
  return Array.from({ length: rows }, (_, row) => {
    const line = cells.slice(row * wide, (row + 1) * wide);
    return [line.map(([glyph]) => glyph).join(''), line.map(([, role]) => role).join('')] as const;
  });
}

/** Which share of its leaves is hidden by flowers at each step of its bloom (`YearNow.bloom`). */
const BLOOMS = [0, 0.13, 0.3, 0.48] as const;
/** The step that a clump is at: each opens a little sooner or later than the rest. */
const bloomStep = (seed: number, bloom: number) =>
  Math.min(3, Math.max(0, Math.round(3.4 * bloom * between([0.7, 1.15], sample(seed, 1, 311)))));
/** One in flower: spikes stand together, so most flowers are beside others. */
export function flowered(art: Art, seed: number, step: number): Art {
  const share = BLOOMS[step];
  if (!share) return art;
  return art.map(([glyphs, roles], row) => {
    let [leaves, tones] = ['', ''];
    for (let col = 0; col < glyphs.length; col++) {
      const inner = glyphs[col] === '&' || glyphs[col] === '%';
      const luck =
        0.55 * sample(seed * 61 + (col >> 1), row >> 1, 312) +
        0.45 * sample(seed * 67 + col, row, 313);
      const blooms = inner && luck < 0.5 + (share - 0.5) * 0.62;
      leaves += blooms ? '*' : glyphs[col]!;
      tones += blooms ? 'a' : roles[col]!;
    }
    return [leaves, tones] as const;
  });
}

/** Those that a wave goes through, as they are without it: it changes them often. No more than so many. */
const calm = new Map<string, Art>();
const KEPT = 32;
function calmArt(key: string, look: ClumpArt, bloom: number): Art {
  const known = calm.get(key);
  if (known) return known;
  if (calm.size >= KEPT) calm.clear();
  const art = flowered(clumpArt(look), look.shape, bloom);
  calm.set(key, art);
  return art;
}

/** The tones of the leaves, from the dark up, and what one leans like that a wave takes along, by its way. */
const TONES = 'dpl';
const LEANS = [')', '\\', 'v', '/', '(', '\\', '^', '/'] as const;

/**
 * One `cols` characters long as a wave goes through it: its leaves are in the light on a crest, and at the
 * front of that they lean the way it goes; in a trough they are dark. A low one takes them a step that way.
 */
export function rocked(art: Art, cols: number, { way, crests, full }: Swell): Art {
  const [east, south] = stepOf(way);
  const [wide, rows] = [art[0]![0].length, art.length];
  return art.map(([glyphs, roles], row) => {
    let [leaves, tones] = ['', ''];
    for (let col = 0; col < wide; col++) {
      const [glyph, role] = [glyphs[col]!, roles[col]!];
      const x = col + 0.5 - wide / 2,
        y = (row + 0.5 - rows / 2) * ASPECT;
      const along = Math.floor(((x * east + y * south) / cols + 0.5) * crests.length);
      const at = Math.min(crests.length - 1, Math.max(0, along));
      const [here, tone] = [crests[at], TONES.indexOf(role)];
      if (tone < 0 || here === '-') {
        leaves += glyph;
        tones += role;
        continue;
      }
      const up = here === '^';
      tones += full ? (up ? 'l' : 'd') : TONES[Math.min(2, Math.max(0, tone + (up ? 1 : -1)))]!;
      const inner = glyph === '&' || glyph === '%';
      const front = up && full && at + 1 < crests.length && crests[at + 1] !== '^';
      leaves += inner ? (front ? LEANS[way]! : up ? '&' : '%') : glyph;
    }
    return [leaves, tones] as const;
  });
}

/** What of a clump is seen (wildlife/hyacinth-drift.ts `Clump`). */
type Floating = Spot & {
  washed?: Washed | undefined;
  seed: number;
  kind: Kind;
  size: number;
  vx: number;
  vy: number;
  /** The way the water goes, a step of one meter. */
  flow: Spot;
  /** And how fast, m/s. */
  course: { speed: number };
  way: number;
  bobs: number;
  sways: Spot;
  swell: Swell | undefined;
  grown: number;
  torn: (Spot & { since: number }) | undefined;
};
/**
 * The water that trails after one that is pushed: from what speed through it, m/s, and up to how many
 * m a character it can be told; and the leaves that come off a mat then, where to, m, and for how
 * long, s.
 */
const TRAIL = { from: 0.45, wide: 1.2, glyphs: ['~', '~', '.'] } as const;
const TORN = {
  seconds: 7,
  to: [[-1.1, 0.5], [0.4, -1.2]],
  glyphs: ['%', '&'],
} as const; // prettier-ignore

/** What rain on the mountain washes down the river: branches that turn as they go, and streaks of foam. */
export type Washed = 'branch' | 'foam';
/** Darker and redder than any roof, for a straight row of `=` is one of those (theme.ts). */
const BARKS = [0xc0642c, 0xa85426, 0xc87238] as const;
const SCUM = 0xfff4dc;
/** How long they are, of a hyacinth in their place, and in characters at most. */
const LONG = { branch: 1.4, foam: 2.4 } as const;
const MOST = { branch: 6, foam: 24 } as const;
/** Characters along a way, by how steep it is on the screen. */
const alongs = (x: number, y: number) =>
  Math.abs(y) < 0.4 * Math.abs(x) ? '=' : Math.abs(x) < 0.4 * Math.abs(y) ? '|' : x * y > 0 ? '\\' : '/'; // prettier-ignore
function drawWashed(pen: Pen, { seed, size, grown, flow, way }: Floating, washed: Washed) {
  const { wide, tall } = pen;
  const foam = washed === 'foam';
  // Foam lies along the river, a branch as it has turned.
  const [x, y] = foam ? [flow.x, flow.y] : [Math.cos(way), Math.sin(way)];
  const next = 1 / Math.max(Math.abs(x) / wide, Math.abs(y) / tall);
  const count = Math.max(
    2,
    Math.min(MOST[washed], Math.round((LONG[washed] * size * grown) / next)),
  );
  const glyph = alongs(x / wide, y / tall);
  for (let i = 0; i < count; i++) {
    const far = (i - (count - 1) / 2) * next;
    const [col, row] = [(x * far) / wide, (y * far) / tall];
    const end = i === 0 || i === count - 1;
    const luck = sample(seed, i, 306);
    if (foam) pen.mark(end || luck < 0.25 ? '-' : '~', col, row, faded(SCUM, end ? 1 : 0));
    // It is thickest in the middle.
    else pen.mark(end && glyph === '=' ? '-' : glyph, col, row, BARKS[(seed >>> 8) % BARKS.length]!); // prettier-ignore
    // A twig to one side of it, now and then.
    if (!foam && i > 0 && count > 2 && luck < 0.45)
      pen.mark(luck < 0.22 ? "'" : ',', col - Math.sign(y || 1), row + (luck < 0.22 ? -1 : 1), BARKS[1]); // prettier-ignore
  }
}

/** One where it is, on the water; `bloom` is how many of them are in flower, 0-1. */
export function drawClump(pen: Pen, clump: Floating, clock: number, bloom = 0) {
  if (clump.washed) return drawWashed(pen, clump, clump.washed);
  const { seed, kind, size, grown, flow, torn, sways, swell } = clump;
  const { wide, tall } = pen;
  const cols = Math.max(1, Math.round((size * grown) / wide));
  const turns = turnsOf(cols);
  const turn = Math.round((clump.way / (2 * Math.PI)) * turns) % turns;
  const look: ClumpArt = {
    kind,
    shape: seed % SHAPES,
    cols,
    turn: (turn + turns) % turns,
    step: cols > BY_HAND ? Math.floor(clump.bobs) & 1 : 0,
  };
  const green = GREENS[(seed >>> 8) % GREENS.length]!;
  const blooms = bloomStep(seed, bloom);
  const key = `hyacinth/${kind}/${look.shape}/${cols}/${look.turn}/${look.step}/${blooms}`;
  const waves = swell && /[v^]/.test(swell.crests) ? swell : undefined;
  const art = waves
    ? {
        key: `${key}/${waves.way}${waves.crests}${waves.full ? '!' : ''}`,
        art: () => rocked(calmArt(key, look, blooms), cols, waves),
      }
    : { key, art: () => flowered(clumpArt(look), look.shape, blooms) };
  pen.art(art, 0, 0, [green, FLOWER]);

  // How it goes through the water, not along with it.
  const river = clump.course.speed;
  const [dx, dy] = [clump.vx - river * flow.x, clump.vy - river * flow.y];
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
      const x = torn.x + east * off + flow.x * river * age - clump.x - sways.x,
        y = torn.y + south * off + flow.y * river * age - clump.y - sways.y;
      if (Math.hypot(x, y) < size / 2 + 0.3) return;
      pen.mark(TORN.glyphs[i]!, x / wide, y / tall, faded(green, age > 0.7 * TORN.seconds ? 2 : 1));
    });
}
