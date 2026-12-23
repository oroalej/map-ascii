/**
 * A round cast net from above (wildlife/fishers.ts): it leaves the hands as a bundle, opens in the air
 * like a flower, first its petals and then all of it, with small weights round its rim, and lies on
 * the water until it has sunk. Hauled in, it closes again.
 */
import type { Art } from '../drawings/stamps';
import { ringPart, RINGS } from '../life/rings';
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { between, easeOut, faded } from '../touch/ink';
import type { Paints, Pen } from '../touch/touches';

export const NET = {
  /** How wide it opens, m from its middle; and how small it still is as it leaves the hands. */
  radius: 2.25,
  bundle: 0.3,
  /** How long it is in the air, and by when, 0-1 of that, it is all open. */
  flies: 0.9,
  open: 0.85,
  /** How far its rim draws in between its petals as they show, and until how far open, 0-1. */
  sag: 0.6,
  petals: 0.92,
  /** How much closer together it is once it is down on the bottom, and hauled up to the boat. */
  sunk: 0.88,
  hauled: 0.24,
  /**
   * From afar it is drawn larger than it is, up to so many times, for as long as it takes to be this
   * many characters across: in fewer it has no petals.
   */
  least: 7.2,
  larger: 1.6,
} as const;
/** How much larger than it is a net is drawn where a character covers so much ground, m. */
export const enlarged = (wide: number) =>
  Math.min(NET.larger, Math.max(1, (NET.least * wide) / (2 * NET.radius)));
/** What is left of it as it sinks: all of it at first, then its lines, then only its rim, by s. */
const SINKS = { thin: 0.7, rim: 1.7, gone: 3 } as const;
/** How far out the ring runs that it leaves, m from its rim, and for how long; and the drops, s. */
const RING = { runs: 3.4, seconds: 2.6, drops: 0.35 } as const;
/** Its lines, its rim and its mesh, dry, and through the water. */
const DRY: Paints = [0xe6e8e2, 0xfbf7ea, 0x9fb2b8],
  WET: Paints = [0x86a9bf, 0xbfd8e4, 0x4f7086];
const LINE = 0xb9c4c4,
  RIPPLE = 0xc9e6ff,
  DROP = 0xe6f4ff,
  SILVER = 0xf6fbff;

/**
 * `fine`: all of its mesh; `thin`: only its lines and rim; `rim`: only the weights; `gathered`: its
 * mesh in folds.
 */
export type Weave = 'fine' | 'thin' | 'rim' | 'gathered';

/** The nearest odd number: it has a middle character, from which its lines go out to all sides. */
export const odd = (n: number) => Math.max(1, 2 * Math.round((n - 1) / 2) + 1);

/** `sag`: how far, 0-1, its rim draws in between its six petals; 0 is round. */
export function netArt(cols: number, rows: number, sag: number, weave: Weave): Art {
  const [cx, cy] = [(cols - 1) / 2, (rows - 1) / 2];
  /** How far from its middle, 1 at the rim, and how much of a petal is there, 1 along its middle. */
  const place = (x: number, y: number) => {
    const [u, v] = [(2 * x) / cols, (2 * y) / rows];
    return [Math.hypot(u, v), Math.abs(Math.cos(3 * Math.atan2(v, u)))] as const;
  };
  // A small one would be square if it took every character that it touches.
  const full = cols > 11 ? 1 : 0.97;
  const inside = (x: number, y: number) => {
    const [far, petal] = place(x, y);
    return far <= full - sag * (1 - petal);
  };
  const at = (x: number, y: number): string => {
    if (!inside(x, y)) return '  ';
    if (!x && !y) return cols < 3 ? '%a' : weave === 'rim' ? '  ' : '*a';
    const [left, right, up, down] = [
      !inside(x - 1, y),
      !inside(x + 1, y),
      !inside(x, y - 1),
      !inside(x, y + 1),
    ];
    const spoke = !x ? '|' : !y ? '-' : Math.abs(x) === Math.abs(y) ? (x * y > 0 ? '\\' : '/') : '';
    if (left || right || up || down) {
      if (rows === 1) return x < 0 ? '(a' : ')a';
      // Clear between two petals.
      if (sag > 0.25 && cols > 5 && place(x, y)[1] < (cols > 11 ? 0.6 : 0.45))
        return cols > 11 && !((x + y) & 1) ? '.c' : '  ';
      // Every other one of its weights, with the two at its ends.
      if (weave === 'rim' && (x + y + cx) & 1) return '  ';
      // A weight at the end of each line, but none on a corner.
      const corner = x && Math.abs(y) === cy;
      if (spoke && cols > 8 && !sag && !corner) return 'oa';
      if (!y) return x < 0 ? '(a' : ')a';
      if (left && right) return up ? '.a' : "'a";
      if (!x) return '-a';
      // How steeply it runs there, in rows to a column.
      const steep = Math.abs((x / y) * (rows / cols) ** 2);
      if (!(left || right)) return '-a';
      if (cols < 5 || ((up || down) && steep < 0.62)) return up ? '.a' : "'a";
      if (steep > 1.6) return left ? '(a' : ')a';
      return left === y < 0 ? '/a' : '\\a';
    }
    if (weave === 'rim') return '  ';
    if (weave === 'gathered') return (x + y) & 1 ? '%p' : ':c';
    if (spoke) return `${spoke}p`;
    if (weave === 'thin') return (x + 2 * y) % 4 ? '  ' : '.c';
    return (x + y) & 1 ? ':c' : '.c';
  };
  return Array.from({ length: rows }, (_, row) => {
    const cells = Array.from({ length: cols }, (_, col) => at(col - cx, row - cy));
    return [cells.map((cell) => cell[0]).join(''), cells.map((cell) => cell[1]).join('')];
  });
}

/** How it looks at a moment. `depth`, 0-1: how far under water it is. */
export type NetLook = { radius: number; sag: number; weave: Weave; depth: number };

/** In the air, `age` s after it left the hands. */
export function flying(age: number): NetLook {
  const open = easeOut(age / NET.flies / NET.open, 1.6);
  return {
    radius: between([NET.bundle, NET.radius], open),
    sag: open < NET.petals ? NET.sag * (1 - open / 1.35) : 0,
    weave: 'fine',
    depth: 0,
  };
}
/** How far it has come on its way through the air, 0-1: it slows down as it opens. */
export const flown = (age: number) => easeOut(age / NET.flies, 1.7);
/** On the water and below, `age` s after it came down; nothing once it is out of sight. */
export function sinking(age: number): NetLook | undefined {
  if (age >= SINKS.gone) return undefined;
  return {
    radius: NET.radius * between([1, NET.sunk], ramp(age, SINKS.thin, SINKS.gone)),
    sag: 0,
    weave: age < SINKS.thin ? 'fine' : age < SINKS.rim ? 'thin' : 'rim',
    depth: age / SINKS.gone,
  };
}
/** On its way in, `share` 0-1 of it. */
export const hauled = (share: number): NetLook => ({
  radius: NET.radius * between([NET.sunk, NET.hauled], easeOut(share, 1.2)),
  sag: 0,
  weave: share < 0.3 ? 'thin' : 'gathered',
  depth: Math.max(0, 0.75 - 1.6 * share),
});

/** So much of the way from one color to another, 0xRRGGBB. */
export const mixed = (from: number, to: number, share: number) =>
  [16, 8, 0].reduce(
    (all, by) => all * 256 + Math.round(between([(from >> by) & 255, (to >> by) & 255], share)),
    0,
  );

/** Its middle where the pen is. */
export function drawNet({ art, wide, tall }: Pen, { radius, sag, weave, depth }: NetLook) {
  const across = 2 * radius * enlarged(wide);
  const cols = odd(across / wide);
  const rows = Math.min(cols, odd(across / tall));
  // In steps, so that there are only a few drawings of it at any zoom.
  const drawn = Math.round(sag * 10) / 10;
  const share = Math.ceil(depth * 4) / 4;
  const paints = DRY.map((dry, i) => mixed(dry!, WET[i]!, share)) as unknown as Paints;
  art(
    {
      key: `net${cols}x${rows}/${drawn}/${weave}`,
      art: () => netArt(cols, rows, drawn, weave),
      // What is under the water leaves its ripples be.
      bare: weave === 'thin' || weave === 'rim',
    },
    0,
    0,
    paints,
  );
}

/** What it does to the water, `age` s after it came down there: its weights prick it all round. */
export function drawSplash({ mark, wide, tall }: Pen, age: number, seed: number) {
  if (age < 0 || age >= RING.seconds) return;
  const rim = NET.radius * enlarged(wide);
  const across = rim / wide;
  if (age < RING.drops && wide < 1.2) {
    const drops = Math.min(18, Math.max(6, Math.round(2.2 * across)));
    const off = rim + 0.35 + 0.9 * (age / RING.drops);
    for (let i = 0; i < drops; i++) {
      const turn = (2 * Math.PI * (i + 0.6 * sample(seed, i, 301))) / drops;
      const far = off + 0.4 * sample(seed, i, 302);
      const down = (Math.sin(turn) * far) / tall;
      mark(down < 0 ? "'" : '.', (Math.cos(turn) * far) / wide, down, DROP);
    }
  }
  const t = ramp(age, 0.22, RING.seconds);
  if (!t) return;
  const radius = across + 0.8 + (RING.runs / wide) * easeOut(t, 1.5);
  const color = faded(RIPPLE, t < 0.3 ? 0 : t < 0.65 ? 1 : 2);
  const [cols, rows] = [Math.ceil(radius), Math.ceil(radius / RINGS.aspect)];
  for (let dy = -rows; dy <= rows; dy++)
    for (let dx = -cols; dx <= cols; dx++) {
      const part = ringPart(dx, dy, radius);
      if (!part) continue;
      // It breaks up as it runs out, a sixteenth of the way round at a time.
      const piece = Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 8);
      if (sample(seed, piece, 303) < 1.15 * t - 0.2) continue;
      mark(part, dx, dy, color);
    }
}

/** The line it hangs on, from the hands at the pen to a place, m: `slack` leaves gaps in it. */
export function drawLine(
  { mark, wide, tall }: Pen,
  [east, south]: readonly [number, number],
  slack: boolean,
) {
  const [across, down] = [east / wide, south / tall];
  const steps = Math.round(Math.max(Math.abs(across), Math.abs(down)));
  const [ax, ay] = [Math.abs(across), Math.abs(down)];
  const lean = ay < ax * 0.3 ? '-' : ax < ay * 0.5 ? '|' : across * down < 0 ? '/' : '\\';
  for (let i = 1; i < steps; i++) {
    if (slack && i % 2) continue;
    mark(slack ? '.' : lean, (across * i) / steps, (down * i) / steps, faded(LINE, slack ? 1 : 0));
  }
}

/**
 * What comes up with it: drops off its rim, and the fish in it, which flash here and there as they
 * turn. `share` as `hauled`.
 */
export function drawCatch(
  { mark, wide, tall }: Pen,
  share: number,
  age: number,
  fish: number,
  seed: number,
) {
  const radius = hauled(share).radius * enlarged(wide);
  if (wide < 0.8)
    for (let i = 0; i < 4; i++) {
      const beat = age * 2.4 + i / 4;
      if (beat % 1 > 0.45) continue;
      const turn = 2 * Math.PI * sample(seed, Math.floor(beat) * 4 + i, 304);
      const far = radius + 0.3 + 0.5 * (beat % 1);
      mark(',', (Math.cos(turn) * far) / wide, (Math.sin(turn) * far) / tall, faded(DROP, 1));
    }
  if (share < CATCH.shows) return;
  for (let i = 0; i < fish; i++) {
    const beat = age * 2.6 + i * 0.37;
    if (beat % 1 > 0.6) continue;
    const turn = Math.floor(beat) * 16 + i;
    const way = 2 * Math.PI * sample(seed, turn, 305);
    const far = radius * 0.75 * Math.sqrt(sample(seed, turn, 306));
    const glyph = '<>^v'[Math.floor(4 * sample(seed, turn, 307))]!;
    mark(glyph, (Math.cos(way) * far) / wide, (Math.sin(way) * far) / tall, SILVER);
  }
}
/** From when on, 0-1 of the haul, the fish in it are seen. */
export const CATCH = { shows: 0.4 } as const;
