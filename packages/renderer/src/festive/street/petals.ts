/** Petals thrown from the roofs onto a street: they drift down, and lie there for a while. */
import { localMetricProjection } from '@atlas/shared';
import { clamp, dimmed, On, type Ink, type Stage } from '../../scenes/stage';
import type { LngLat } from '../types';
import type { Way } from './way';

/** Up to how large a character one can tell any, m, and those of a whole handful at once. */
const SHOWS = 1.35,
  HEAPS = 2.4;
/** How long one falls, and lies, s. */
const FALLS = 3.4,
  LIES = 13;
/** Those who throw at the image: one so many m along the street, near it, every so many s, so many. */
const THROWS = { apart: 13, near: 34, every: 3.6, petals: 9 } as const;
/** The visitor's: how many handfuls from a roof, s apart, and how many petals are in one. */
const HANDFULS = { times: 4, apart: 1.1, petals: 16 } as const;
const COLORS: readonly Ink[] = [0xffa6c4, 0xfff4f0, 0xffdf72, 0xff86ac, 0xfff4f0];
const FALLING = ["'", '*', '*', '~'];

/** One petal, `age` s after it was let go, from a place to another, in m; `over` those who stand there, it lies on them. */
function petal(
  stage: Stage,
  n: number,
  age: number,
  from: readonly [number, number],
  to: readonly [number, number],
  over = false,
) {
  if (age < 0 || age > FALLS + LIES) return;
  const share = clamp(age / (FALLS * (0.8 + 0.4 * stage.dice(n, 61))));
  // It flies out at first, and then sinks and rocks.
  const gone = 1 - (1 - share) ** 1.8;
  const rocks = (1 - share) * 0.9;
  const own = stage.dice(n, 62) * 6;
  const x = from[0] + (to[0] - from[0]) * gone + rocks * Math.sin(age * 3.1 + own);
  const y = from[1] + (to[1] - from[1]) * gone + rocks * Math.cos(age * 2.3 + own);
  if (!stage.sees(x, y)) return;
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const color = COLORS[Math.floor(stage.dice(n, 63) * COLORS.length)]!;
  if (share < 1) {
    const turn = Math.floor(age * 5 + own);
    stage.set(col, row, FALLING[turn % FALLING.length]!, color, On.lit);
  } else if (stage.dice(n, 64) * LIES > age - FALLS && (over || stage.isFree(col, row)))
    stage.set(col, row, stage.dice(n, 65) < 0.5 ? ',' : "'", dimmed(color, 0.12), On.land);
}

/** Those along the street who throw petals at the images as they come by, `images` m along it. */
export function petalsAlong(stage: Stage, way: Way, images: readonly number[]) {
  if (stage.wide > SHOWS || !images.length) return;
  const [least, most] = [Math.min(...images) - THROWS.near, Math.max(...images) + THROWS.near];
  for (let k = Math.ceil(least / THROWS.apart); k * THROWS.apart < most; k++) {
    const s = k * THROWS.apart;
    if (s < 0 || s > way.length) continue;
    const off = Math.min(...images.map((at) => Math.abs(at - s)));
    if (off > THROWS.near) continue;
    const { at, angle, sides } = way.after(s);
    const [x, y] = stage.spot([at[0], at[1]]);
    if (!stage.sees(x, y, 20)) continue;
    const right = stage.dice(k, 51) < 0.5 ? -1 : 1;
    const wall = right * (sides[right < 0 ? 0 : 1]! + 2);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const place = (along: number, aside: number) =>
      [x + cos * along - sin * aside, y + sin * along + cos * aside] as const;
    const from = place(0, wall);
    const now = stage.time / THROWS.every + stage.dice(k, 52);
    for (let turn = Math.floor(now); turn > now - (FALLS + LIES) / THROWS.every; turn--)
      for (let i = 0; i < THROWS.petals * (1 - off / THROWS.near); i++) {
        const n = (k * 7919 + turn * 104729 + i * 31) | 0;
        const lands = place(
          9 * (stage.dice(n, 53) - 0.5),
          wall - right * (2 + (sides[0] + sides[1]) * stage.dice(n, 54)),
        );
        petal(stage, n, (now - turn) * THROWS.every - 0.5 * stage.dice(n, 55), from, lands);
      }
  }
}

/** Petals the visitor set off: from a roof onto the street, or up from an image all round it. */
export type Throw = { at: LngLat; from: number; own: number; to?: { east: number; south: number } };
export const throwIsOver = ({ from }: Throw, time: number) =>
  time - from > FALLS + LIES + HANDFULS.times * HANDFULS.apart;

export function petalsOf(stage: Stage, { at, from, own, to }: Throw) {
  if (stage.wide > HEAPS) return;
  const age = stage.time - from;
  const [x, y] = stage.spot([at[0], at[1]]);
  if (!to) {
    for (let i = 0; i < 46; i++) {
      const n = own * 977 + i;
      const [way, far] = [stage.dice(n, 56) * 2 * Math.PI, 2 + 8 * stage.dice(n, 57)];
      petal(stage, n, age - 0.25 * stage.dice(n, 55), [x, y], [x + Math.cos(way) * far, y + Math.sin(way) * far], true); // prettier-ignore
    }
    return;
  }
  // The nearest of the street, and a good part of it to either side.
  const { east, south } = to;
  const far = Math.hypot(east, south) || 1;
  for (let hand = 0; hand < HANDFULS.times; hand++)
    for (let i = 0; i < HANDFULS.petals; i++) {
      const n = own * 977 + hand * 64 + i;
      const [out, wide] = [0.8 + 0.5 * stage.dice(n, 56), 9 * (stage.dice(n, 57) - 0.5)];
      petal(
        stage,
        n,
        age - hand * HANDFULS.apart - 0.3 * stage.dice(n, 55),
        [x, y],
        [x + east * out - (south / far) * wide, y + south * out + (east / far) * wide],
        true,
      );
    }
  // Whoever throws them, up there: an arm goes out with each handful.
  if (age > HANDFULS.times * HANDFULS.apart + 2) return;
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const arm = age % HANDFULS.apart < 0.4 && age < HANDFULS.times * HANDFULS.apart;
  stage.set(col, row, '@', 0x8a6a56, On.lit);
  stage.set(col - 1, row, arm && east < 0 ? '~' : '#', 0xfff4f0, On.lit);
  stage.set(col + 1, row, arm && east >= 0 ? '~' : '#', 0xffa6c4, On.lit);
}

/** Where a place lies from another, m east and south. */
export function between(from: LngLat, to: LngLat) {
  const [east, north] = localMetricProjection([from[0], from[1]]).to([to[0], to[1]]);
  return { east, south: -north };
}
