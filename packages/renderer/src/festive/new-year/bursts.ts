/**
 * Fireworks from straight above: a spark that comes up at whoever looks, a flower of sparks that
 * opens, hangs and goes out, and the smoke of it, which the wind takes. Each is as large as it is.
 */
import type { FireworkVariant } from '@atlas/shared';
import { softly } from '../../scenes/noise';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';

const TURN = Math.PI * 2;
/** The color it opens in, and its second one. */
export type Hues = readonly [Ink, Ink];
export const HUES: readonly Hues[] = [
  [0xffc84a, 0xfff2c8],
  [0xff4838, 0xffd060],
  [0x58f088, 0xf0ffe4],
  [0x58a4ff, 0xf4f8ff],
  [0xff5cc0, 0xffe0a0],
  [0xff9a2c, 0xff5038],
];

export type Shot = {
  /** Which it is, always the same number for the same one. */
  id: number;
  /** Where it is over the ground (ground.ts). */
  x: number;
  y: number;
  /** How far its sparks fly, m. */
  radius: number;
  kind: FireworkVariant;
  hues: Hues;
  /** Since it was fired, s, and how long it takes to climb. */
  age: number;
  rise: number;
};

/** Nearer than this, m a character, large sparks are three characters wide. */
const FAT = 1.4;
/** How long sparks last from the moment they fly, s: a willow's hang on and come down as embers. */
const LASTS: Record<FireworkVariant, number> = { peony: 3, chrysanthemum: 3.4, ring: 2.7, willow: 4.6 }; // prettier-ignore
/** How soon it is open: the larger, the more this is. */
const OPENS = 2.6;
/** How fast the wind takes sparks, m/s for a wind of 1, and smoke. */
const DRIFTS = 1.6,
  BLOWS = 3.4;
/** The smoke of one is there from so long after it opens, and gone after so many s. */
export const SMOKE = [0.7, 7.5] as const;

/** How far open it is after `t` s, 0-1: sparks fly fast and are soon held back by the air. */
const opened = (t: number) => 1 - Math.exp(-OPENS * t);

/** How strongly it lights what is under it, 0-1: it comes and goes, and never flashes. */
export function shineOf({ age, rise, kind }: Shot): number {
  const t = age - rise;
  return t < 0 ? 0 : ease(0, 0.45, t) * (1 - ease(0.3, 1, t / LASTS[kind]));
}

/** Whether there is anything of it but smoke. */
export const isLit = ({ age, rise, kind }: Shot) => age < rise + LASTS[kind];

/** One sheet of sparks: how far out it is, 0-1, how many there are, and how each looks. */
type Sheet = {
  out: number;
  count: number;
  ink: Ink;
  /** How long a tail each draws behind it toward the middle, 0-1 of its way. */
  tail: number;
  tag: number;
};

/** How many characters a circle takes that is so many m wide. */
const around = ({ wide, tall }: Stage, radius: number) => Math.PI * (radius / wide + radius / tall);

function sheetsOf(stage: Stage, { kind, radius, hues: [ink, second] }: Shot): Sheet[] {
  const round = around(stage, radius);
  const some = (share: number, most: number) => Math.round(clamp(round * share, 7, most));
  switch (kind) {
    case 'ring':
      return [
        { out: 1, count: some(0.8, 210), ink, tail: 0.05, tag: 1 },
        { out: 0.34, count: some(0.2, 44), ink: second, tail: 0, tag: 2 },
      ];
    case 'chrysanthemum':
      return [
        { out: 1, count: some(0.4, 84), ink, tail: 0.42, tag: 1 },
        { out: 0.55, count: some(0.18, 38), ink: second, tail: 0.3, tag: 2 },
      ];
    case 'willow':
      return [{ out: 1, count: some(0.34, 66), ink: 0xffc050, tail: 0.62, tag: 1 }];
    default:
      return [
        { out: 1, count: some(0.74, 190), ink, tail: 0.12, tag: 1 },
        { out: 0.7, count: some(0.44, 110), ink, tail: 0.08, tag: 2 },
        { out: 0.36, count: some(0.2, 44), ink: second, tail: 0, tag: 3 },
      ];
  }
}

/** What a spark looks like as it burns down. */
const headOf = (share: number, far: boolean) =>
  far && share < 0.17 ? '#' : share < 0.62 ? '*' : share < 0.8 ? '+' : share < 0.9 ? "'" : '.';
/** From farther up than this, m a character, they are denser as they fly off, and their tails brighter: thin ones are lost among roofs. */
const FAR = 2.6;

/** One at its place on the stage, `wind` m/s across and down. */
export function burst(
  stage: Stage,
  shot: Shot,
  x: number,
  y: number,
  wind: readonly [number, number],
) {
  const { age, rise, radius, id, kind } = shot;
  if (age < rise) {
    climb(stage, shot, x, y);
    return;
  }
  const t = age - rise,
    share = t / LASTS[kind];
  if (share >= 1) return;
  const { wide, tall } = stage;
  const open = opened(t);
  const [dx, dy] = [wind[0] * DRIFTS * t, wind[1] * DRIFTS * t];
  // White-hot as they fly off, and dark red embers at the end.
  const hot = 1 - ease(0, 0.35, t),
    old = ease(0.6, 1, share);
  // Close by each spark is more than a character.
  const fat = wide < FAT && radius > 30 * wide;
  for (const { out, count, ink, tail, tag } of sheetsOf(stage, shot)) {
    const turn = stage.dice(id, 60 + tag) * TURN;
    const paint = mix(mix(ink, 0xfffbe8, 0.85 * hot), dimmed(ink, 0.45), old);
    for (let i = 0; i < count; i++) {
      const own = (id * 61 + i) & 0xffff;
      const loose = stage.dice(own, 70 + tag);
      // They go out one by one, the first of them soon after half its time.
      if (share > 0.5 + 0.5 * stage.dice(own, 80 + tag)) continue;
      const angle = turn + ((i + 0.55 * (loose - 0.5)) / count) * TURN;
      const far = radius * out * open * (0.92 + 0.12 * stage.dice(own, 90 + tag));
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const long = tail * far * (1 - 0.35 * old);
      // Each step of its tail is a character farther in.
      const step = Math.max(1e-6, 1 / (Math.abs(cos) / wide + Math.abs(sin) / tall));
      const steps = Math.min(16, Math.floor(long / step));
      const lean = leanOf(cos, sin);
      for (let n = steps; n > 0; n--) {
        const back = n / (steps + 1);
        // It is thin where it began, and has gaps as it burns down.
        if (stage.dice(own + n * 7, 100) < old * 0.8 + back * 0.25) continue;
        const at = far - n * step;
        const glyph = back < 0.35 ? '+' : back < 0.8 && share < 0.6 ? lean : "'";
        stage.mark(x + dx + cos * at, y + dy + sin * at, glyph, dimmed(paint, wide > FAR ? 0.4 * back : 0.12 + 0.55 * back), On.lit); // prettier-ignore
      }
      // Some of the last ones crackle.
      const crackles = share > 0.55 && kind !== 'willow' && stage.dice(own, 200 + stage.beat(5)) < 0.12; // prettier-ignore
      spark(stage, x + dx + cos * far, y + dy + sin * far, crackles ? '*' : headOf(share + 0.1 * loose, wide > FAR), crackles ? 0xfff4d8 : paint, fat); // prettier-ignore
    }
  }
  if (t < 0.3) heart(stage, x, y, Math.min(radius * 0.12, 5) * (1 - t / 0.3));
}

/** One of its sparks, with the map kept off both its sides, or it would drown among the roofs. */
function spark(stage: Stage, x: number, y: number, glyph: string, ink: Ink, fat: boolean) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const beside = fat ? 2 : 1;
  for (let n = -beside; n <= beside; n++) if (n && stage.isFree(col + n, row)) stage.clear(col + n, row); // prettier-ignore
  if (fat) for (const n of [-1, 1]) stage.set(col + n, row, glyph === '*' ? '+' : glyph, dimmed(ink, 0.25), On.lit); // prettier-ignore
  stage.set(col, row, glyph, ink, On.lit);
}

/** The flash in its middle, a few characters at most. */
function heart(stage: Stage, x: number, y: number, radius: number) {
  const { wide, tall } = stage;
  for (let dy = -Math.floor(radius / tall); dy <= radius / tall; dy++)
    for (let dx = -Math.floor(radius / wide); dx <= radius / wide; dx++)
      if (Math.hypot(dx * wide, dy * tall) <= radius)
        stage.mark(x + dx * wide, y + dy * tall, dx || dy ? '#' : '@', 0xfffbea, On.lit);
}

/** It comes up: from a point to a star with sparks round it, a thread of them behind. */
function climb(stage: Stage, { age, rise, id, radius }: Shot, x: number, y: number) {
  const up = age / rise;
  const way = stage.dice(id, 50) * TURN;
  const strays = Math.min(12, radius * 0.25);
  const at = (share: number): [number, number] => {
    const left = (1 - share) ** 1.6 * strays;
    return [x + Math.cos(way) * left, y + Math.sin(way) * left];
  };
  for (let n = 5; n > 0; n--) {
    const share = up - n * 0.07;
    if (share > 0) stage.mark(...at(share), n > 3 ? '.' : "'", dimmed(0xffa040, n * 0.14), On.lit);
  }
  const [hx, hy] = at(up);
  const ink = mix(0xff9038, 0xfff4d0, up);
  stage.mark(hx, hy, up < 0.25 ? '.' : up < 0.55 ? '+' : '*', ink, On.lit);
  // The nearer it is, the larger.
  if (up > 0.6 && stage.wide < 2.4)
    for (const [col, row] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) // prettier-ignore
      stage.mark(hx + col * stage.wide, hy + row * stage.tall, up > 0.82 ? '+' : "'", dimmed(ink, 0.25), On.lit); // prettier-ignore
}

/** Its grays, from thin to thick, */
const GRAYS = Array.from({ length: 12 }, (_, i) => mix(0x3c4250, 0x7c8494, i / 11));
/** and its characters, from dense to thin. */
const PUFF = '%o%:;:,.';
/** Where it is no thicker than this, not even the thickest of its clumps shows. */
const THIN = 0.088;
/** The smoke it leaves: soft clumps that spread and go with the wind, lit by whatever goes off near. */
export function haze(
  stage: Stage,
  { age, rise, radius, id }: Shot,
  x: number,
  y: number,
  wind: readonly [number, number],
) {
  const [from, lasts] = SMOKE;
  const t = age - rise - from;
  if (t < 0 || t > lasts) return;
  const { wide, tall } = stage;
  const share = t / lasts;
  const size = radius * (0.42 + 0.5 * Math.sqrt(share));
  if (size < 1.6 * wide) return;
  const [cx, cy] = [x + wind[0] * BLOWS * (t + from), y + wind[1] * BLOWS * (t + from)];
  if (!stage.sees(cx, cy, size)) return;
  const thick = ease(0, 0.16, share) * (1 - share) ** 1.2;
  const billows = softly();
  const own = (id % 31) * 1.7;
  // What is a few characters across has clumps of one or two.
  const clump = Math.max(size / 2.6, wide * 2.2);
  const top = Math.max(0, Math.floor((cy - size) / tall)),
    bottom = Math.min(stage.rows - 1, Math.floor((cy + size) / tall));
  const left = Math.max(0, Math.floor((cx - size) / wide)),
    right = Math.min(stage.cols - 1, Math.floor((cx + size) / wide));
  for (let row = top; row <= bottom; row++) {
    const v = (row + 0.5) * tall - cy;
    for (let col = left; col <= right; col++) {
      const u = (col + 0.5) * wide - cx;
      const off = (u * u + v * v) / (size * size);
      if (off >= 1) continue;
      const most = thick * (1 - off);
      if (most < THIN || stage.taken(col, row)) continue;
      const puff = billows(u / clump + own + 40, v / clump + own + 40 - share * 1.5);
      const dense = most * (0.35 + 1.5 * (puff - 0.25)) - 0.13;
      if (dense <= 0) continue;
      const glyph = PUFF[Math.min(PUFF.length - 1, Math.floor((1 - clamp(dense * 2.2)) * PUFF.length + stage.grain(col, row, 9)))]!; // prettier-ignore
      stage.set(col, row, glyph, GRAYS[Math.floor(clamp(dense * 1.8) * 11)]!);
    }
  }
}
