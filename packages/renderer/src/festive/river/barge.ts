/**
 * The barge that carries both images, from straight above: tiers decked with flowers of many colors,
 * each inside the one below it, with the two images side by side on top, and men on every plank of
 * the deck and hanging on to its sides. What its canopy and its lamps are like is illustrative.
 */
import { seated, type Pose } from '../../scenes/crafts';
import { clamp, mix, On, scaleOf, type Ink, type Stage } from '../../scenes/stage';
import { streamer } from '../../scenes/vessels';
import { canopyAt, raincoatsOf, umbrellasOf, type FestiveWeather } from '../weather';
import { AFLOAT, BANDS, FLAME, GOLD, floating, isHigh, WARM, WHITE, within } from './glim';
import type { Mirror } from './mirror';

/** Its deck with its outriggers, m; the deck alone is what the simulation knows (life/vehicles.ts). */
export const BARGE = { length: 15.5, width: 12.5 } as const;
/** How far out from the middle each part of it begins, as a share of that. */
const MEN = 0.72,
  FLOWERS = 0.6,
  EAVES = 0.49,
  UPPER = 0.38,
  ROOF = 0.22;
/**
 * How far out a place is that is such shares of its half length and half width out, 1 at its edge. Its
 * corners are a little round, so it looks the same whichever way it heads.
 */
export const outOf = (a: number, b: number) => Math.cbrt(Math.abs(a * a * a) + Math.abs(b * b * b));
export const SHIRTS: readonly Ink[] = [0xffd21f, 0xffe04a, 0xffd21f, 0xfff6dc];
/** Yellow raincoats over yellow shirts: in the rain too it is a ring of gold from afar. */
export const COATS: readonly Ink[] = [0xf0d460, 0xffe04a, 0xf6e6a0, 0xcfe2ee];
export const GARLAND: readonly Ink[] = [0xff6fa8, 0xffffff, 0xffd84a, 0x8cc8ff, 0xff7a50, 0xc89cff];
/** So many bulbs round its eaves. */
export const BULBS = 24;

export type Shown = {
  /** How much of what shines is lit, 0-1, and which way the wind takes its flags. */
  glim: number;
  wind: number;
  /** How long ago it was greeted, s; below 0 if it wasn't. */
  cheered: number;
  weather: FestiveWeather;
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
  const { weather } = shown;
  const umbrellas = up ? 0 : umbrellasOf(0.16, weather);
  // On a map that leans it towers over the water it takes up (festive/stand/pagoda.ts).
  const towers = !plain && !!stage.stand;
  for (let row = middle - down; row <= middle + down; row++)
    for (let col = mid - across; col <= mid + across; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      const out = outOf((2 * u) / length, (2 * v) / width);
      const [c, r] = [col - mid, row - middle];
      if (towers && out <= 1) continue;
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
        const ink = out < EAVES ? WHITE : GARLAND[(((c + r) % 6) + 6) % 6]!;
        stage.set(col, row, men ? '@' : '#', men ? 0xffd21f : mix(ink, WHITE, 0.3), AFLOAT);
        continue;
      }
      if (out > MEN) {
        const over =
          umbrellas && canopyAt(scaleOf(stage), c + 64, r + 64, umbrellas, 0, weather.gale);
        if (over) stage.set(col, row, over.glyph, over.ink, AFLOAT);
        else man(stage, col, row, c, r, close, up, up ? 0 : 0.85 * raincoatsOf(weather));
        continue;
      }
      const n = (c + 64) * 128 + r + 64;
      const garland = out > FLOWERS || (out > UPPER && out <= EAVES && within(stage, 0.8));
      if (garland) {
        stage.set(col, row, '%&*'[Math.floor(stage.dice(n, 81) * 3)]!, GARLAND[Math.floor(stage.dice(n, 82) * GARLAND.length)]!, AFLOAT); // prettier-ignore
      } else if (out > EAVES) {
        const bulb = Math.floor((Math.atan2(v / width, u / length) / (2 * Math.PI) + 1) * BULBS);
        const lit = glim > 0.4 && (((bulb - runs) % 3) + 3) % 3 > 0;
        stage.set(col, row, lit ? '*' : '#', lit ? mix(GOLD, FLAME, 0.4 + 0.6 * glim) : mix(GOLD, 0xc87818, 0.5 * glim), AFLOAT); // prettier-ignore
      } else if (out > ROOF) stage.set(col, row, '#', mix(WHITE, WARM, 0.12 * glim), AFLOAT);
      else stage.set(col, row, '%', mix(0xffb014, FLAME, flare), AFLOAT);
    }
  if (towers) return stage.stand!.pagoda(stage.stand!.relief, pose, shown, flare, up);
  if (!plain && weather.cover > 0.05)
    covered(stage, pose, mid, middle, across, down, weather, glim);
  // Both images on top: hers under a crown, and his in a frame.
  if (!plain)
    for (const [side, around] of [
      [-1, '()'],
      [1, '[]'],
    ] as const) {
      // prettier-ignore
      const at = mid + side * (close ? 3 : 2);
      stage.set(at, middle, 'O', 0xffffff, AFLOAT);
      for (const i of [0, 1]) stage.set(at - 1 + i * 2, middle, around[i]!, GOLD, AFLOAT);
      if (close) for (const i of [-1, 1]) stage.set(at, middle + i, '-', GOLD, AFLOAT);
    }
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

/** Its frame, and what glints on it as it moves in the wind. */
const SHEET: Ink = 0xbfe6f4;
/**
 * A clear sheet over the images and the tiers round them, drawn from its middle outward as it begins to
 * rain: its edge, and folds of light that run over it. Below it all shows as before, and the flowers
 * further down stay in the rain.
 */
function covered(
  stage: Stage,
  { x, y, angle }: Pose,
  mid: number,
  middle: number,
  across: number,
  down: number,
  { cover, gale }: FestiveWeather,
  glim: number,
) {
  // prettier-ignore
  const { wide, tall, time } = stage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const edge = EAVES * Math.min(1, cover * 1.3);
  const thick = Math.max(wide, tall) / BARGE.width;
  for (let row = middle - down; row <= middle + down; row++)
    for (let col = mid - across; col <= mid + across; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      const out = outOf((2 * u) / BARGE.length, (2 * v) / BARGE.width);
      if (out > edge) continue;
      const fold = Math.sin((u + v * 0.8) * 1.3 - time * (0.8 + 2.6 * gale));
      if (out > edge - thick) stage.set(col, row, Math.abs(dy) * wide > Math.abs(dx) * tall ? '=' : '|', mix(SHEET, WHITE, 0.3 + 0.3 * fold), AFLOAT); // prettier-ignore
      else if (fold > 0.86) stage.set(col, row, '/', mix(SHEET, WHITE, 0.5), AFLOAT);
      else if (out > ROOF) stage.set(col, row, '#', mix(mix(WHITE, WARM, 0.12 * glim), SHEET, 0.3), AFLOAT); // prettier-ignore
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
  /** `raincoatsOf` */
  coats: number,
) {
  if (!close) {
    const own = c + r * 3 + 512;
    const shirt = coats && stage.dice(own, 153) < coats ? COATS[own % 4]! : SHIRTS[own % 4]!;
    const glyph = up ? '*' : (c + r) & 1 ? '@' : '0';
    stage.set(col, row, glyph, up ? WHITE : shirt, AFLOAT);
    return;
  }
  // A head between two shoulders, and a gap; each row half of that further on.
  const at = (c + (r & 1) * 2 + 512) % 4;
  const own = Math.floor((c + (r & 1) * 2 + 512) / 4) * 7 + r * 3;
  const coat = coats > 0 && stage.dice(own, 153) < coats;
  const shirt = (coat ? COATS : SHIRTS)[((own % 4) + 4) % 4]!;
  if (at === 3) stage.clear(col, row, AFLOAT);
  else if (at === 1)
    stage.set(col, row, coat ? 'o' : '@', coat ? shirt : BANDS[((own % 5) + 5) % 5]!, AFLOAT); // prettier-ignore
  else stage.set(col, row, up ? (at ? '/' : '\\') : '#', at ? mix(shirt, 0, 0.18) : shirt, AFLOAT);
}
