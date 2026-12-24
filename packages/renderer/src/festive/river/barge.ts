/**
 * The barge that carries the image, from straight above: a canopy of tiers, gold, white and gold
 * again, each inside the one below it, with a cross at its middle; bulbs that run round its eaves,
 * flowers under them, and men on every plank of the deck and of the outriggers.
 */
import { seated, type Pose } from '../../scenes/crafts';
import { clamp, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { streamer } from '../../scenes/vessels';
import { AFLOAT, FLAME, GOLD, floating, isHigh, WARM, WHITE, within } from './glim';
import type { Mirror } from './mirror';

/** Its deck with its outriggers, m; the deck alone is what the simulation knows (life/vehicles.ts). */
export const BARGE = { length: 15.5, width: 12.5 } as const;
/** How far out from the middle each part of it begins, as a share of that. */
const MEN = 0.72,
  FLOWERS = 0.64,
  EAVES = 0.5,
  ROOF = 0.25;
/** Corners a little round, so it looks the same whichever way it heads. */
const SQUARE = 3;
const SHIRTS: readonly Ink[] = [0xffd21f, 0xffe04a, 0xffd21f, 0xfff6dc];
const GARLAND: readonly Ink[] = [0xff6fa8, 0xffffff, 0xff8fc0];
/** So many bulbs round its eaves. */
const BULBS = 24;

export type Shown = {
  /** How much of what shines is lit, 0-1, and which way the wind takes its flags. */
  glim: number;
  wind: number;
  /** How long ago it was greeted, s; below 0 if it wasn't. */
  cheered: number;
};
const flareOf = ({ cheered }: Shown) => (cheered < 0 ? 0 : clamp(1 - cheered / 6));

/** Its light on the water and the banks, which grows as the day goes. */
export function bargeLight(stage: Stage, mirror: Mirror, { x, y, angle }: Pose, shown: Shown) {
  const flare = flareOf(shown);
  // From high up it lights as many characters, not as many meters.
  const pool = Math.max(15, stage.wide * 9) + 13 * shown.glim + 10 * flare;
  stage.glow(x, y, pool * 0.9, 0xffa838, 0.3 + 0.5 * shown.glim + 0.3 * flare);
  mirror.shine(x, y, pool * 1.25, 0.7 + 0.75 * shown.glim + 0.6 * flare, pool * 0.85, angle);
}

export function barge(stage: Stage, lies: Pose, shown: Shown) {
  const { wide, tall } = stage;
  const high = isHigh(stage);
  // From high up it stays a light of a few characters; and before that its parts are told apart no more.
  const plain = !within(stage, 1.5);
  const [length, width] = high
    ? [Math.max(BARGE.length, wide * 7), Math.max(BARGE.width, tall * 3.6)]
    : [BARGE.length, BARGE.width];
  const pose = seated(stage, lies, [length, width]);
  const { x, y, angle } = pose;
  if (!stage.sees(x, y, length)) return;
  const { glim, wind, cheered } = shown;
  const flare = flareOf(shown);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // A little dark water all round it, so it stands apart; from high up its light, for the same.
  const margin = high ? wide * 1.6 : Math.max(0.9, wide * 0.9);
  const reach = length / 2 + margin;
  const [mid, middle] = [Math.floor(x / wide), Math.floor(y / tall)];
  const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const close = within(stage, 0.5);
  const up = cheered >= 0 && cheered < 3.5 && Math.floor(cheered * 2.5) % 2 === 0;
  const runs = stage.beat(2.4);
  for (let row = middle - down; row <= middle + down; row++)
    for (let col = mid - across; col <= mid + across; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      const [a, b] = [Math.abs(u) / (length / 2), Math.abs(v) / (width / 2)];
      const out = (a ** SQUARE + b ** SQUARE) ** (1 / SQUARE);
      const [c, r] = [col - mid, row - middle];
      if (out > 1) {
        if (out > 1 + margin / (width / 2)) continue;
        if (high) stage.set(col, row, '=', mix(WARM, GOLD, glim), floating(stage));
        else stage.clear(col, row, AFLOAT);
        continue;
      }
      if (high) {
        // All of it is light, the brightest thing on the river.
        stage.set(col, row, '#', out < EAVES ? WHITE : mix(GOLD, FLAME, 0.6 + 0.4 * glim), On.lit | On.over); // prettier-ignore
        continue;
      }
      if (plain) {
        const men = out > 0.85;
        stage.set(col, row, men ? '@' : '#', men ? 0xffd21f : out < EAVES ? WHITE : FLAME, AFLOAT);
        continue;
      }
      if (out > MEN) {
        man(stage, col, row, c, r, close, up);
        continue;
      }
      const n = (c + 64) * 128 + r + 64;
      const garland = out > FLOWERS && within(stage, 0.8);
      if (garland) {
        stage.set(col, row, '%&*'[Math.floor(stage.dice(n, 81) * 3)]!, GARLAND[Math.floor(stage.dice(n, 82) * 3)]!, AFLOAT); // prettier-ignore
      } else if (out > EAVES) {
        const bulb = Math.floor((Math.atan2(v / width, u / length) / (2 * Math.PI) + 1) * BULBS);
        const lit = glim > 0.4 && (((bulb - runs) % 3) + 3) % 3 > 0;
        stage.set(col, row, lit ? '*' : '#', lit ? mix(GOLD, FLAME, 0.4 + 0.6 * glim) : mix(GOLD, 0xc87818, 0.5 * glim), AFLOAT); // prettier-ignore
      } else if (out > ROOF) stage.set(col, row, '#', mix(WHITE, WARM, 0.12 * glim), AFLOAT);
      else stage.set(col, row, '%', mix(0xffb014, FLAME, flare), AFLOAT);
    }
  // The cross on top, over the image.
  if (close) {
    for (let i = -2; i <= 2; i++) stage.set(mid + i, middle, '=', 0xffffff, AFLOAT);
    for (const i of [-1, 1]) stage.set(mid, middle + i, '|', 0xffffff, AFLOAT);
  }
  stage.set(mid, middle, high ? '#' : '+', 0xffffff, high ? On.lit | On.over : AFLOAT);
  if (plain) rays(stage, mid, middle, across, down, glim);
  if (!within(stage, 1.3)) return;
  // Flags at its four corners.
  for (const [ahead, aside, i] of [
    [0.42, -0.42, 0],
    [0.42, 0.42, 1],
    [-0.42, -0.42, 2],
    [-0.42, 0.42, 3],
  ] as const) {
    // prettier-ignore
    const [u, v] = [ahead * length, aside * width];
    streamer(stage, [x + u * cos - v * sin, y + u * sin + v * cos], wind, 3.4, i & 1 ? [0x5fa8ff, WHITE] : [0xff5f7a, GOLD], i * 2, AFLOAT); // prettier-ignore
  }
}

/** The light that breaks from it, seen from high up: four rays, so the eye finds it at once. */
function rays(
  stage: Stage,
  mid: number,
  middle: number,
  across: number,
  down: number,
  glim: number,
) {
  // prettier-ignore
  const on = On.lit | On.over;
  for (let i = 0; i < 4; i++) {
    const ink = mix(FLAME, WARM, i / 4);
    if (i / 4 > 0.4 + glim) return;
    for (const side of [-1, 1]) {
      stage.set(mid + side * (across + i), middle, '-', ink, on);
      if (i < 2) stage.set(mid, middle + side * (down + i), '|', ink, on);
    }
  }
}

/** One of the men who stand shoulder to shoulder round it, by the character. */
function man(
  stage: Stage,
  col: number,
  row: number,
  c: number,
  r: number,
  close: boolean,
  up: boolean,
) {
  if (!close) {
    const shirt = SHIRTS[(c + r * 3 + 512) % 4]!;
    const glyph = up ? '*' : (c + r) & 1 ? '@' : '0';
    stage.set(col, row, glyph, up ? WHITE : shirt, AFLOAT);
    return;
  }
  // A head between two shoulders, and a gap; each row half of that further on.
  const at = (c + (r & 1) * 2 + 512) % 4;
  const own = Math.floor((c + (r & 1) * 2 + 512) / 4) * 7 + r * 3;
  const shirt = SHIRTS[((own % 4) + 4) % 4]!;
  if (at === 3) stage.clear(col, row, AFLOAT);
  else if (at === 1) stage.set(col, row, '@', 0xb8805c, AFLOAT);
  else stage.set(col, row, up ? (at ? '/' : '\\') : '#', at ? mix(shirt, 0, 0.18) : shirt, AFLOAT);
}
