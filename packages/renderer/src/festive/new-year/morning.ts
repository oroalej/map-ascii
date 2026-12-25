/**
 * New Year by day: stalls with horns and round fruits on the last day of the year, and on the first
 * the red paper of the night, and people with brooms who sweep it up.
 */
import { sample } from '../../life/random';
import { noise } from '../../scenes/noise';
import { isGone, person } from '../../scenes/people';
import { clamp, On, type Ink, type Stage } from '../../scenes/stage';
import type { Site } from './sites';
import { scraps } from './sparks';
import type { Scene } from './street';
import { brolly, isUnder, tarp, washed } from './wet';

/** How many of the places have paper on the ground: every shared one, and so many of the others. */
const LITTERED = 0.7;
/** How long the sweeping of one place takes, of the whole morning. */
const SWEEPS = 0.24;
/** How many have a stall by day: more where people meet. */
const STALLS = [0.14, 0.4] as const;

/** How far from a family's place the edge of the street is, m. */
const CURB = 4.2;
/** From farther up than this, m a character, paper is only a trace of red. */
const FAR = 2.6;

const littered = ({ seed, shared }: Site) => shared || sample(seed, 0, 341) < LITTERED;
/** How far one place has been swept, 0-1. */
export const sweptAt = ({ seed }: Site, swept: number) =>
  swept <= 0 ? 0 : clamp((swept - sample(seed, 0, 342) * (1 - SWEEPS)) / SWEEPS);
export const isStall = ({ seed, plaza }: Site) => sample(seed, 0, 343) < STALLS[plaza ? 1 : 0];

/** What the night left at a place, and whoever sweeps there. */
export function litter({ stage, frame, doings, onto }: Scene, site: Site) {
  // By night one sees what burns, not what is left of it.
  if (!littered(site) || frame.night > 0.5) return;
  const { x: px, y: py, along, away, seed, shared } = site;
  const [x, y] = onto(px, py);
  const [long, broad] = shared ? [8.5, 3.8] : [5 + (seed % 3), 2.8];
  if (!stage.sees(x, y, long + 2)) return;
  const clean = sweptAt(site, doings.swept);
  if (clean >= 1) return;
  const [cx, cy] = [x - Math.cos(away) * 1.6, y - Math.sin(away) * 1.6];
  const dense = doings.scraps * (shared ? 1 : 0.8);
  if (stage.wide > FAR) return trace(stage, seed, cx, cy, along, long, dense * (1 - clean));
  const { wet, cover } = doings;
  scraps(stage, seed, cx, cy, along, [long, broad], dense, clean, wet);
  // On the side of the street, where the water runs.
  if (wet > 0.3) washed(stage, seed, x - Math.cos(away) * CURB, y - Math.sin(away) * CURB, along, long * 1.7, dense * (1 - 0.5 * clean), cover); // prettier-ignore
  if (clean > 0 && cover < sample(seed, 1, 342))
    sweeper(stage, seed, cx, cy, along, long * (2 * clean - 1), broad);
}

/** What the night left where a town gathered, `radius` m each way, and the few who clear it all morning. */
export function litterOf(
  { stage, frame, doings }: Scene,
  own: number,
  x: number,
  y: number,
  radius: number,
) {
  // prettier-ignore
  const { scraps: dense, swept } = doings;
  if (
    dense <= 0 ||
    swept >= 1 ||
    frame.night > 0.5 ||
    stage.wide > FAR ||
    !stage.sees(x, y, radius)
  )
    return;
  const [long, broad] = [radius * 0.8, radius * 0.62];
  const { wet, cover } = doings;
  scraps(stage, own, x, y, 0, [long, broad], dense * 0.9, swept, wet);
  if (wet > 0.3) for (const by of [-1, 1]) washed(stage, own + by, x, y + by * radius * 0.72, 0, radius, dense, cover); // prettier-ignore
  if (swept <= 0 || cover > 0.5) return;
  for (const n of [0, 1, 2])
    sweeper(stage, own * 3 + n, x, y + (n - 1) * broad * 0.55, 0, long * (2 * swept - 1), 1.6);
}

/** The same from so far up that it is a few characters. */
function trace(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  long: number,
  dense: number,
) {
  for (let n = 0; n < 3; n++) {
    if (sample(own, n, 346) > dense) continue;
    const at = (n - 1) * Math.min(long, stage.wide);
    stage.mark(x + Math.cos(angle) * at, y + Math.sin(angle) * at, n % 2 ? '"' : ',', n % 2 ? 0xc8524a : 0x9c3c3a, On.land); // prettier-ignore
  }
}

/** Someone with a broom at the edge of what is left, back and forth across it, a heap before them. */
function sweeper(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  gone: number,
  broad: number,
) {
  if (isGone(stage)) return;
  const { wide, tall, time } = stage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const aside = broad * 1.3 * (noise(time * 0.12, own * 0.7, 8) - 0.5);
  const back = 0.4 * Math.sin(time * 0.6 + own);
  const [sx, sy] = [x + cos * (gone + back) - sin * aside, y + sin * (gone + back) + cos * aside];
  // The heap they push along, which grows.
  const heap = 1.1 + wide * 0.4;
  for (let n = 0; n < 9; n++) {
    const [u, v] = [heap + 1.1 + 0.9 * sample(own, n, 344), 1.7 * (sample(own, n, 345) - 0.5)];
    stage.mark(sx + cos * u - sin * v, sy + sin * u + cos * v, '%;*'[n % 3]!, n % 2 ? 0xc8524a : 0xd08a7c, On.land); // prettier-ignore
  }
  if (wide <= 1.3) {
    // A broom of ribs, in strokes.
    const swing = Math.sin(time * 5.2 + own);
    const lean = angle + 0.75 * swing;
    const from = 0.7 + wide * 0.8;
    for (let n = 0; n < 2; n++) {
      const far = from + n * Math.hypot(Math.cos(lean) * wide, Math.sin(lean) * tall);
      stage.mark(sx + Math.cos(lean) * far, sy + Math.sin(lean) * far, n ? 'W' : swing > 0 ? '/' : '\\', n ? 0xe0b868 : 0xb08a50, On.land); // prettier-ignore
    }
  }
  person(stage, 'townsfolk', own, sx, sy, angle, { stands: stage.beat(1.6) % 3, on: On.land });
}

/** How many of the stalls a storm closes. */
const CLOSED = 0.4;
const AWNINGS: readonly (readonly [Ink, Ink])[] = [
  [0xd06a5c, 0xe8e2d4],
  [0x7f9cc4, 0xe8e2d4],
  [0xd8b45c, 0xe8e2d4],
  [0xd06a5c, 0xe8e2d4],
];
type Stand = Pick<Site, 'x' | 'y' | 'along' | 'away' | 'seed'>;
const FRUITS: readonly Ink[] = [0xe8a04c, 0xa8bc6c, 0xe8c860];
const HORNS: readonly Ink[] = [0xffd23c, 0xff8a6c];
/** A stall: an awning in stripes, and before it a table with round fruits on it and paper horns. */
export function stall(
  { stage, frame, doings, onto }: Scene,
  { x: px, y: py, along, away, seed }: Stand,
) {
  const [x, y] = onto(px, py);
  if (isGone(stage) || !stage.sees(x, y, 8)) return;
  const { wide, tall } = stage;
  const [cos, sin] = [Math.cos(along), Math.sin(along)];
  // Which way the street is, across the stall.
  const front = Math.sign(cos * Math.sin(away) - sin * Math.cos(away)) || 1;
  const [long, deep] = [4.4, Math.max(3.4, 3 * (tall * Math.abs(cos) + wide * Math.abs(sin)))];
  const [cloth, white] = AWNINGS[seed % AWNINGS.length]!;
  const reach = Math.hypot(long, deep) / 2;
  let n = seed;
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const u = dx * cos + dy * sin;
      const v = (dy * cos - dx * sin) * front;
      if (Math.abs(u) > long / 2 || Math.abs(v) > deep / 2) continue;
      if (v > -deep / 6) {
        const stripe = Math.floor(u / Math.max(0.75, wide)) & 1;
        stage.set(col, row, stripe ? '#' : '=', stripe ? cloth : white, On.land);
      } else {
        const horn = ++n % 3 === 0;
        const paints = horn ? HORNS : FRUITS;
        stage.set(col, row, horn ? '<' : 'O', paints[n % paints.length]!, On.land);
      }
    }
  // In the rain a sheet of canvas is over all but the edge of it; in a storm some are tied up and left.
  const { cover, gale } = doings;
  const closed = sample(seed, 1, 343) < CLOSED * gale;
  if (cover > 0) {
    const back = closed ? 0 : 0.5 + tall * 0.5;
    tarp(stage, seed, x + Math.cos(away) * back, y + Math.sin(away) * back, along, [long + 2, deep + 0.4], frame.wind, clamp(cover * 1.6 - 0.6 * sample(seed, 2, 343))); // prettier-ignore
  }
  if (closed) return;
  // Two who buy, on the street's side.
  for (const [i, at] of [-1.1, 1].entries()) {
    const out = deep / 2 + 0.9;
    const [bx, by] = [x + cos * at - Math.cos(away) * out, y + sin * at - Math.sin(away) * out];
    if (cover > 0 && isUnder(seed + i, doings)) brolly(stage, seed + i, bx, by, false, doings);
    else person(stage, i ? 'child' : 'townsfolk', seed + i, bx, by, away, { stands: stage.beat(0.5, i / 3) % 3, on: On.land }); // prettier-ignore
  }
}
