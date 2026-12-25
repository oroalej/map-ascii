/**
 * Fireworks from straight above: a spark that comes up at whoever looks, a flower of sparks that
 * opens, hangs and goes out, and the smoke of it, which the wind takes. Each is as large as it is.
 */
import type { FireworkVariant } from '@atlas/shared';
import { softly } from '../../scenes/noise';
import {
  clamp,
  dimmed,
  ease,
  leanOf,
  mix,
  NUMBERS,
  On,
  type Ink,
  type Stage,
} from '../../scenes/stage';

const TURN = Math.PI * 2;
/** The one color each has, beside white: gold is the most common. */
export const HUES: readonly Ink[] = [0xffc452, 0xffc452, 0xdfe8ff, 0xff8068, 0x82b4ff];

export type Shot = {
  /** Which it is, always the same number for the same one. */
  id: number;
  /** Where it is over the ground (ground.ts). */
  x: number;
  y: number;
  /** How far its sparks fly, m. */
  radius: number;
  kind: FireworkVariant;
  hue: Ink;
  /** Only its light is seen: another one is up there already, or one stands right under them. */
  hidden?: boolean;
  /** How much cloud is before it, 0-1; and whether it is so wet that it never opens (wet.ts). */
  veil?: number;
  fizzles?: boolean;
  /** Since it was fired, s, and how long it takes to climb. */
  age: number;
  rise: number;
};

/** How long sparks last from the moment they fly, s: a willow's hang on and come down as embers. */
const LASTS: Record<FireworkVariant, number> = { peony: 3.4, chrysanthemum: 3.8, ring: 3.2, willow: 4.8 }; // prettier-ignore
/** How soon it is open: the larger, the more this is. */
const OPENS = 3;
/** How fast the wind takes sparks, m/s for a wind of 1, and smoke. */
const DRIFTS = 1.2,
  BLOWS = 3.4;
/** and never faster than so many characters a second, or its rays would blink as they go by. */
const CREEPS = 0.9;
/** The smoke of one is there from so long after it opens, and gone after so many s. */
export const SMOKE = [1.6, 5] as const;

/** How far open it is after `t` s, 0-1: sparks fly fast and are soon held back by the air. */
const opened = (t: number) => 1 - Math.exp(-OPENS * t);

/** How strongly it lights what is under it, 0-1: it comes and goes, and never flashes. */
export function shineOf({ age, rise, kind, veil = 0, fizzles }: Shot): number {
  const t = age - rise;
  if (t < 0 || fizzles) return 0;
  return (1 - 0.6 * veil) * ease(0, 0.45, t) * (1 - ease(0.35, 1, t / LASTS[kind]));
}
/** How dark the map is behind it, 0-1: from just before it opens until its embers are out. */
export function shadeOf({ age, rise, kind, fizzles }: Shot): number {
  if (fizzles) return 0;
  const t = age - rise;
  return ease(-0.4, 0.2, t) * (1 - ease(0.75, 1, t / LASTS[kind]));
}

/** Whether there is anything of it but smoke. */
export const isLit = ({ age, rise, kind, fizzles }: Shot) =>
  age < rise + (fizzles ? PUFFS : LASTS[kind]);
/** How long the puff of one that never opens is there, s. */
const PUFFS = 2.6;

/** From where to where the rays of each kind run, 0-1 of the way, and every other one of them. */
const RAYS: Record<FireworkVariant, { from: number; to: number; other: number }> = {
  peony: { from: 0.3, to: 1, other: 0.66 },
  chrysanthemum: { from: 0.16, to: 1, other: 0.9 },
  ring: { from: 0.7, to: 1, other: 1 },
  willow: { from: 0.12, to: 1, other: 0.82 },
};
/** How many rays there are, by how many characters it is from its middle to a side. */
const raysOf = (across: number) => (across < 7 ? 8 : across < 13 ? 12 : across < 30 ? 16 : 20);
const WHITE: Ink = 0xfffaf0;

/**
 * One at its place on the stage, `wind` m/s across and down: a white heart, straight rays in one color
 * with a star at the end of each, evenly round it, and then embers that burn out from the middle.
 */
export function burst(
  stage: Stage,
  shot: Shot,
  x: number,
  y: number,
  wind: readonly [number, number],
) {
  const { age, rise, radius, id, kind, hue } = shot;
  if (age < rise) return climb(stage, shot, x, y);
  if (shot.fizzles) return fizzle(stage, shot, x, y, wind);
  const t = age - rise,
    share = t / LASTS[kind];
  if (share >= 1) return;
  const { wide, tall } = stage;
  const open = opened(t);
  // It stays on the middles of characters: half of one farther, every ray would run through others.
  const slow = Math.min(1, (CREEPS * wide) / Math.max(1e-6, Math.hypot(...wind) * DRIFTS));
  const [mx, my] = [
    (Math.floor((x + wind[0] * DRIFTS * slow * t) / wide) + 0.5) * wide,
    (Math.floor((y + wind[1] * DRIFTS * slow * t) / tall) + 0.5) * tall,
  ];
  const hot = 1 - ease(0.05, 0.5, t),
    old = ease(0.5, 1, share);
  const { from, to, other } = RAYS[kind];
  const rays = raysOf(radius / wide);
  const { veil = 0 } = shot;
  const paint = dimmed(dimmed(mix(hue, WHITE, 0.8 * hot), 0.5 * old), 0.3 * veil);
  for (let i = 0; i < rays; i++) {
    // One of them points straight up, whatever its number.
    const angle = (i / rays) * TURN - TURN / 4;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const far = radius * open * (i % 2 ? other : to);
    // It burns down from the middle.
    const near =
      radius * open * Math.max(from, 0.62 * ease(0.3, 0.95, share) * (i % 2 ? other : to));
    const step = 1 / Math.max(Math.abs(cos) / wide, Math.abs(sin) / tall);
    const lean = leanOf(cos, sin);
    const last = Math.round(far / step);
    // Counted from the middle, so that each stays where it is while the flower opens.
    for (let n = Math.ceil(near / step), at = n * step; n < last; at += step, n++) {
      const back = (far - at) / Math.max(1e-6, far);
      // Embers have gaps, and more of them the longer they fall.
      if (old > 0 && stage.dice(id + i * 31 + n * 7, 100) < 0.7 * old) continue;
      const glyph = share < 0.45 ? lean : share < 0.7 ? (n % 2 ? '+' : lean) : '.';
      put(stage, mx + cos * at, my + sin * at, glyph, dimmed(paint, 0.5 * back));
    }
    const tip = share < 0.62 ? '*' : share < 0.82 ? '+' : '.';
    put(
      stage,
      mx + cos * step * last,
      my + sin * step * last,
      tip,
      mix(paint, WHITE, 0.55 * (1 - old)),
    );
  }
  heart(stage, mx, my, Math.min(radius * 0.13, 3.4 * wide) * (1 - ease(0.3, 0.55, share)));
  if (veil > 0) cloud(stage, shot, mx, my, veil);
}

/**
 * The low cloud before it: it hides some of its rays, and is lit from behind while it burns. The
 * wind takes both along, for one that went by before the other would make its rays blink.
 */
function cloud(stage: Stage, shot: Shot, x: number, y: number, veil: number) {
  const { radius, hue, id } = shot;
  const { wide, tall } = stage;
  const billows = softly();
  const reach = radius * 1.05;
  const large = Math.max(radius * 0.55, wide * 5);
  const lit = shineOf(shot);
  const from = 0.72 - 0.3 * veil;
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [u, v] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const off = (u * u + v * v) / (reach * reach);
      if (off >= 1) continue;
      const thick = billows(u / large + (id % 97), v / large + (id % 89));
      if (thick < from) continue;
      const bright = 0.55 * lit * (1 - off) + 0.1;
      const glyph = CLOUDS[Math.min(CLOUDS.length - 1, Math.floor((thick - from) * 9 + stage.grain(col, row, 10)))]!; // prettier-ignore
      stage.set(col, row, glyph, mix(0x2a313d, mix(hue, 0xb8c4d6, 0.45), clamp(bright)), On.lit);
    }
}
const CLOUDS = '.:;:%';

/** One too wet to open: its spark goes out in a puff that the wind takes, and a few embers fall. */
function fizzle(
  stage: Stage,
  { age, rise, id }: Shot,
  x: number,
  y: number,
  wind: readonly [number, number],
) {
  const share = (age - rise) / PUFFS;
  if (share >= 1) return;
  const { wide, tall } = stage;
  const size = Math.max(3.4, wide * 2.4) * (0.6 + 0.8 * Math.sqrt(share));
  const [cx, cy] = [x + wind[0] * BLOWS * (age - rise), y + wind[1] * BLOWS * (age - rise)];
  billow(stage, cx, cy, size, { thick: 1.5 * (1 - share), own: id % 31, clump: size / 1.6 });
  for (let n = 0; n < 4; n++) {
    const angle = stage.dice(id + n, 51) * TURN;
    const far = size * (0.3 + share);
    if (share < 0.7) stage.mark(x + Math.cos(angle) * far, y + Math.sin(angle) * far, n % 2 ? "'" : '.', dimmed(0xff9a40, share), On.lit); // prettier-ignore
  }
  if (share < 0.25) stage.set(Math.floor(x / wide), Math.floor(y / tall), '+', 0xffc070, On.lit);
}

/** One character of it, with nothing right beside it. */
function put(stage: Stage, x: number, y: number, glyph: string, ink: Ink) {
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  for (const by of [col - 1, col + 1]) if (stage.isFree(by, row)) stage.clear(by, row);
  stage.set(col, row, glyph, ink, On.lit);
}

/** Its bright middle. */
function heart(stage: Stage, x: number, y: number, radius: number) {
  const { wide, tall } = stage;
  if (radius < wide * 0.3) return;
  for (let dy = -Math.floor(radius / tall); dy <= radius / tall; dy++)
    for (let dx = -Math.floor(radius / wide); dx <= radius / wide; dx++)
      if (Math.hypot(dx * wide, dy * tall) <= radius)
        stage.mark(x + dx * wide, y + dy * tall, dx || dy ? '#' : '@', WHITE, On.lit);
}

/** It comes up: from a point to a star with sparks round it, a thread of them behind. */
function climb(stage: Stage, { age, rise, id, radius }: Shot, x: number, y: number) {
  const up = age / rise;
  const way = stage.dice(id, 50) * TURN;
  const strays = Math.min(12, radius * 0.25);
  const at = (share: number): [number, number] => {
    // The last of its way it comes straight up, and only gets brighter.
    const left = Math.max(0, 1 - share / 0.55) ** 1.6 * strays;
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
const PUFF = '::;:,,..';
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
  const { wide } = stage;
  const share = t / lasts;
  const size = radius * (0.42 + 0.5 * Math.sqrt(share));
  if (size < 1.6 * wide) return;
  const [cx, cy] = [x + wind[0] * BLOWS * (t + from), y + wind[1] * BLOWS * (t + from)];
  // What is a few characters across has clumps of one or two.
  const clump = Math.max(size / 2.6, wide * 2.2);
  const thick = ease(0, 0.16, share) * (1 - share) ** 1.2;
  billow(stage, cx, cy, size, { thick, own: (id % 31) * 1.7, clump, turn: share * 1.5 });
}

type Billow = { thick: number; own: number; clump: number; turn?: number; grays?: readonly Ink[] };
/** Smoke or steam `size` m each way round a place, where nothing but dark ground is. */
export function billow(
  stage: Stage,
  cx: number,
  cy: number,
  size: number,
  { thick, own, clump, turn = 0, grays = GRAYS }: Billow,
) {
  if (!stage.sees(cx, cy, size)) return;
  const { wide, tall } = stage;
  const billows = softly();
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
      if (most < THIN || !isBare(stage, col, row, grays !== GRAYS)) continue;
      const puff = billows(u / clump + own + 40, v / clump + own + 40 - turn);
      const dense = most * (0.35 + 1.5 * (puff - 0.25)) - 0.13;
      if (dense <= 0) continue;
      const glyph = PUFF[Math.min(PUFF.length - 1, Math.floor((1 - clamp(dense * 2.2)) * PUFF.length + stage.grain(col, row, 9)))]!; // prettier-ignore
      stage.set(col, row, glyph, grays[Math.floor(clamp(dense * 1.8) * 11)]!);
    }
  }
}
/** Whether nothing is there; `dark`: or only ground that was left empty. */
const isBare = ({ marks, cols }: Stage, col: number, row: number, dark: boolean) => {
  const mark = marks[(row * cols + col) * 4 + 3]!;
  return !mark || (dark && mark === EMPTY);
};
const EMPTY = NUMBERS[32]!;
