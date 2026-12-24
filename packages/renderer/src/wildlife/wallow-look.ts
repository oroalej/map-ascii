/**
 * What a carabao that lies in the heat does to the water or the mud around it (wildlife/wallow.ts),
 * from straight above: its pool, the rings that open round it, and what flies when it heaves itself
 * about. The animal itself is drawn with whoever else is about (figures/animals.ts `carabao-bath`).
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { between, easeOut, faded } from '../touch/ink';
import type { Pen } from '../touch/touches';
import type { Pool } from './wallow-sites';

/** The light on the water, and its foam; and what hardly stirs it, a little lighter than it is. */
const RIPPLE = 0xc9e6ff,
  FOAM = 0xf2f8ff;
export const LAP = 0x5c9fe0;
/** Mud: under the shade of its own ridges, as it is, where it shines; and thrown up, dry and wet. */
const MUD = {
  ...{ dark: 0x50392a, own: 0x6c4c33, light: 0x8a6643 },
  ...{ flung: 0x7a5839, wet: 0x96724c },
} as const;

/** Where an animal lies, by meters from the pen's place, and its way, radians from east to south. */
export type Lying = { east: number; south: number; way: number };
/** Its back is a line this far behind its middle and ahead of it, m, and so wide to either side. */
const BACK = { behind: 1.3, ahead: 1.2, half: 0.8 } as const;

/** How far a place is from the back of an animal, m to the east and to the south. */
export function fromBack({ east, south, way }: Lying) {
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  return (x: number, y: number): [number, number] => {
    const along = (x - east) * cos + (y - south) * sin;
    const on = Math.min(BACK.ahead, Math.max(-BACK.behind, along));
    return [x - east - on * cos, y - south - on * sin];
  };
}

/** The rim of a pool, by the way there, around 1; two shapes, both uneven all round. */
const WAVES = [
  [0.6, 2.1, 4.4],
  [2.9, 0.4, 1.3],
] as const;
const rimOf = (shape: number, way: number) => {
  const [a, b, c] = WAVES[shape % WAVES.length]!;
  return (
    1 + 0.08 * Math.cos(2 * way + a) + 0.1 * Math.cos(3 * way + b) + 0.06 * Math.cos(5 * way + c)
  );
};
type Shape = Pick<Pool, 'long' | 'wide' | 'turn' | 'shape'>;
/** How far out from the middle of a pool a place is, m east and south of it: its rim is at 1. */
export function depthIn({ long, wide, turn, shape }: Shape, x: number, y: number): number {
  // `turn` goes from east to north.
  const way = (-turn * Math.PI) / 4;
  const [u, v] = [
    (x * Math.cos(way) + y * Math.sin(way)) / long,
    (y * Math.cos(way) - x * Math.sin(way)) / wide,
  ];
  return Math.hypot(u, v) / rimOf(shape, Math.atan2(v, u));
}

/** Smooth heights between dice thrown at whole numbers, 0-1. */
function heaped(x: number, y: number, tag: number): number {
  const [col, row] = [Math.floor(x), Math.floor(y)];
  const at = (i: number, k: number) => sample((col + i) * 7919 + (row + k) * 104729, 0, tag);
  const [u, v] = [x - col, y - row].map((t) => t * t * (3 - 2 * t)) as [number, number];
  return between([between([at(0, 0), at(1, 0)], u), between([at(0, 1), at(1, 1)], u)], v);
}
/**
 * How the mud lies, from its hollows to its ridges: a character and what it is painted, `p` its own,
 * `a` light and `c` dark. It is thin as water is, but brown, and here and there a lump of it stands out.
 */
const HEAPS = [
  [0.3, '~c'],
  [0.4, '-c'],
  [0.55, '~p'],
  [0.63, '=p'],
  [0.76, '~p'],
  [0.85, '%c'],
  [1, '~a'],
] as const;
/** The rim, trodden flat, and what was flung over it: how far out each goes, and how much is there. */
const RIM = { soft: 0.84, flung: 1.16, share: 0.34 } as const;

export function poolArt(pool: Shape, wide: number, tall: number): Art {
  const reach = RIM.flung * 1.24 * pool.long;
  const [cols, rows] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const art: [string, string][] = [];
  for (let row = -rows; row <= rows; row++) {
    let [glyphs, roles] = ['', ''];
    for (let col = -cols; col <= cols; col++) {
      const [x, y] = [col * wide, row * tall];
      const depth = depthIn(pool, x, y);
      const dice = sample((row + 512) * 1024 + col + 512, pool.shape, 260);
      let [glyph, role] = [' ', ' '];
      if (depth < RIM.soft) {
        // Longer than it is wide, as an animal that rolls about leaves it.
        const heap = heaped(x * 0.95 + 40, y * 1.5 + 40, 261 + pool.shape) * 0.8 + dice * 0.2;
        [glyph, role] = [...HEAPS.find(([upTo]) => heap <= upTo)![1]] as [string, string];
      } else if (depth < 1)
        [glyph, role] = [dice < 0.5 ? '%' : dice < 0.8 ? ':' : ';', dice < 0.25 ? 'a' : 'p'];
      else if (depth < RIM.flung && dice < RIM.share)
        [glyph, role] = [dice < 0.12 ? ':' : '.', 'p'];
      glyphs += glyph;
      roles += role;
    }
    art.push([glyphs, roles]);
  }
  return art;
}
/** The pool, its middle at the pen's place. */
export function drawPool({ art, wide, tall }: Pen, pool: Shape) {
  const key = `mud/${pool.long}/${pool.turn}/${pool.shape}/${wide.toFixed(3)}`;
  art({ key, art: () => poolArt(pool, wide, tall), bare: true }, 0, 0, [
    MUD.own,
    MUD.light,
    MUD.dark,
  ]);
}

/** What the rings and the splashes go over. */
export type Bath = {
  /** Without it, water. */
  mud?: boolean;
  /** Whether it goes that far, by meters from the pen's place. */
  holds?: (east: number, south: number) => boolean;
};

/**
 * A ring breaks up as it opens: in how many pieces, and what share of them is gone at first and in the
 * end; and how much further out it is here than there.
 */
const BREAKS = { pieces: 23, gone: [0.12, 0.6], uneven: 0.07 } as const;
/** For what share of its time it is white, on water. */
const WHITE = 0.38;
type Ring = {
  /** Seconds since it began, and how long it takes. */
  age: number;
  seconds: number;
  /** How far from the animal's back it starts and ends, m. */
  from: number;
  to: number;
  seed: number;
  /** How many steps dimmer than others it is; and its color, if not that of a splash. */
  dim?: number;
  color?: number;
};
/** A ring round an animal: long as it is itself at first, and rounder the wider it gets. */
export function drawRing({ mark, wide, tall }: Pen, lying: Lying, ring: Ring, bath: Bath = {}) {
  const { age, seconds, from, to, seed, dim = 0, color: own } = ring;
  const t = age / seconds;
  if (t < 0 || t >= 1) return;
  const far = between([from, to], easeOut(t, 1.5));
  // White at first, and then of the water it dies away in.
  const color = faded(
    own ?? (bath.mud ? MUD.wet : t < WHITE ? RIPPLE : LAP),
    Math.floor(t * 2.6) + dim,
  );
  const gone = between(BREAKS.gone, t);
  const reach = far * (1 + BREAKS.uneven) + BACK.behind + wide;
  const off = fromBack(lying);
  // No place that is further than this from the middle of the ring is on it.
  const most = far * BREAKS.uneven + Math.max(wide, tall) / 2;
  const [left, right] = [lying.east - reach, lying.east + reach].map((x) => Math.round(x / wide));
  const [top, bottom] = [lying.south - reach, lying.south + reach].map((y) => Math.round(y / tall));
  for (let down = top!; down <= bottom!; down++)
    for (let across = left!; across <= right!; across++) {
      const [x, y] = [across * wide, down * tall];
      const [dx, dy] = off(x, y);
      const away = Math.sqrt(dx * dx + dy * dy);
      if (!away || Math.abs(away - far) > most) continue;
      const [ox, oy] = [Math.abs(dx) / away, Math.abs(dy) / away];
      const round = Math.atan2(y - lying.south, x - lying.east);
      const here = far * (1 + BREAKS.uneven * Math.cos(3 * round + seed));
      // A character as the ring goes through it: it is taller than it is wide.
      if (Math.abs(away - here) >= 0.5 * Math.max(ox * wide, oy * tall)) continue;
      const piece = Math.floor((round / Math.PI + 1) * 0.5 * BREAKS.pieces);
      if (sample(seed, piece, 262) < gone || bath.holds?.(x, y) === false) continue;
      const glyph = oy < 0.5 * ox ? (dx < 0 ? '(' : ')') : ox < 0.42 * oy ? '-' : dy < 0 ? '.' : "'"; // prettier-ignore
      mark(glyph, across, down, color);
    }
}

export type Splash = {
  age: number;
  seed: number;
  /** 0-1: from a soft heave to an animal that rolls right over. */
  size: number;
};
/** How many drops fly, how far, m and at least characters, and for how long, s, by `Splash.size`. */
const DROPS = {
  many: [5, 44],
  reach: [
    [0.5, 1.2],
    [1.4, 5],
  ],
  least: [1.5, 4.5],
  seconds: [0.45, 0.95],
  late: 0.22,
} as const;
/** How long foam boils round it, s, and how far, m; and how long what fell stays: on water, and mud. */
const AFTER = { foam: [0.3, 0.9], reach: [0.7, 2.3], water: 0.55, mud: [2.4, 4.2] } as const;
/** For so long there are drops in the air, s, and none is further from its middle than this, m. */
export const FLIES = DROPS.seconds[1] + DROPS.late,
  FLUNG = 8;

type Drop = { east: number; south: number; at: number; index: number; landed: number };
/** Where the drops are: `at` 0-1 through their flight, or `landed` so many seconds ago. */
function* drops({ wide, tall }: Pen, lying: Lying, { age, seed, size }: Splash): Generator<Drop> {
  const many = Math.round(between(DROPS.many, size));
  const reach = [0, 1].map((i) => between([DROPS.reach[0][i]!, DROPS.reach[1][i]!], size));
  for (let index = 0; index < many; index++) {
    const dice = (tag: number) => sample(seed, index, tag);
    const seconds = between(DROPS.seconds, dice(263)) * (0.7 + 0.3 * size);
    const at = (age - DROPS.late * dice(264)) / seconds;
    if (at < 0) continue;
    // To every side, off the edge of its back as it is drawn: over it they would hide it.
    const turn = (2 * Math.PI * (index + 0.8 * dice(265))) / many;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const on = between([-BACK.behind, BACK.ahead], 0.5 + 0.5 * Math.cos(turn - lying.way));
    const far =
      BACK.half +
      tall +
      Math.max(DROPS.least[0] * wide, Math.min(DROPS.least[1] * wide, 2.2 * size), between(reach as [number, number], dice(266) ** 0.8)) * easeOut(at, 1.5); // prettier-ignore
    yield {
      east: lying.east + on * Math.cos(lying.way) + cos * far,
      south: lying.south + on * Math.sin(lying.way) + sin * far,
      ...{ at, index, landed: (at - 1) * seconds },
    };
  }
}
/** What is in the air, over everybody. */
export function drawDrops(pen: Pen, lying: Lying, splash: Splash, { mud }: Bath = {}) {
  for (const { east, south, at, index } of drops(pen, lying, splash)) {
    if (at >= 1) continue;
    // The higher the closer to whoever looks down on it.
    const high = 4 * at * (1 - at);
    const heavy = index % 3 === 0;
    const glyph = mud
      ? high > 0.7 && heavy ? '%' : high > 0.35 ? '*' : ':'
      : high > 0.7 && heavy ? '*' : high > 0.35 ? (index & 1 ? "'" : ':') : '.'; // prettier-ignore
    const color = mud ? (index & 1 ? MUD.flung : MUD.wet) : at > 0.75 ? RIPPLE : FOAM;
    pen.mark(glyph, east / pen.wide, south / pen.tall, color);
  }
}
/** The foam it beats up, and where the drops came down: on the water, or on whatever ground is there. */
export function drawFoam(pen: Pen, lying: Lying, splash: Splash, { mud, holds }: Bath = {}) {
  const { mark, wide, tall } = pen;
  const { age, seed, size } = splash;
  if (age < 0) return;
  for (const { east, south, index, landed } of drops(pen, lying, splash)) {
    if (landed < 0) continue;
    const stays = mud ? between(AFTER.mud, sample(seed, index, 267)) : AFTER.water;
    const t = landed / stays;
    if (t >= 1) continue;
    const glyph = mud ? (index % 3 ? (index & 1 ? '.' : ',') : ':') : t < 0.4 ? '-' : '.';
    const color = mud ? MUD.own : RIPPLE;
    mark(glyph, east / wide, south / tall, faded(color, Math.floor(t * 3)));
  }
  const t = age / between(AFTER.foam, size);
  if (t >= 1) return;
  const far = BACK.half + Math.max(wide, between(AFTER.reach, size)) * easeOut(0.35 + t, 2);
  const reach = far + BACK.ahead;
  const [cols, rows] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const [col, row] = [Math.round(lying.east / wide), Math.round(lying.south / tall)];
  const from = fromBack(lying);
  // It boils: other characters every so often.
  const beat = Math.floor(age * 9);
  for (let down = row - rows; down <= row + rows; down++)
    for (let across = col - cols; across <= col + cols; across++) {
      const [x, y] = [across * wide, down * tall];
      const off = Math.hypot(...from(x, y));
      if (off > far || off < BACK.half || holds?.(x, y) === false) continue;
      const dice = sample(seed + beat, (down - row + 64) * 128 + across - col + 64, 268);
      if (dice > 0.85 * (1 - t) * (1.25 - off / far)) continue;
      const glyph = mud ? '%*=:'[Math.floor(dice * 40) & 3]! : "*%:'"[Math.floor(dice * 40) & 3]!;
      mark(
        glyph,
        across,
        down,
        mud ? (dice < 0.2 ? MUD.wet : MUD.flung) : dice < 0.3 ? FOAM : RIPPLE,
      );
    }
}
