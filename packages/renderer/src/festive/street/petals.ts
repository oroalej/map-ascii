/**
 * Petals the visitor throws from a roof onto a street: they drift down, and lie there for a while.
 * No account of the day has any, so nobody throws them by themselves.
 */
import { localMetricProjection } from '@atlas/shared';
import { clamp, dimmed, On, type Ink, type Stage } from '../../scenes/stage';
import type { LngLat } from '../types';

/** Up to how large a character one can tell a handful of them, m. */
const HEAPS = 2.4;
/** How long one falls, and lies, s. */
const FALLS = 3.4,
  LIES = 13;
/** The visitor's: how many handfuls from a roof, s apart, and how many petals are in one. */
const HANDFULS = { times: 5, apart: 1.1, petals: 34 } as const;
const COLORS: readonly Ink[] = [0xffa6c4, 0xfff4f0, 0xffdf72, 0xff86ac, 0xfff4f0];
const FALLING = ["'", '*', '*', '~'];
/** What the weather does to them: in the rain they fall sooner, and stick where they fall; a gale takes them along, m east and south. */
export type Blown = { rain: number; east: number; south: number };
const CALM: Blown = { rain: 0, east: 0, south: 0 };
/** How far a gale carries one, m. */
export const CARRIES = 5;

/** One petal, `age` s after it was let go, from a place to another, in m; `over` those who stand there, it lies on them. */
function petal(
  stage: Stage,
  n: number,
  age: number,
  from: readonly [number, number],
  to: readonly [number, number],
  over: boolean,
  { rain, east, south }: Blown,
) {
  if (age < 0 || age > FALLS + LIES) return;
  const falls = FALLS * (1 - 0.4 * rain);
  const share = clamp(age / (falls * (0.8 + 0.4 * stage.dice(n, 61))));
  // It flies out at first, and then sinks and rocks.
  const gone = 1 - (1 - share) ** 1.8;
  const rocks = (1 - share) * 0.9;
  const own = stage.dice(n, 62) * 6;
  // Not all of them as far, so a handful is drawn out into a trail.
  const [far, taken] = [1 - 0.25 * rain, share * (0.4 + 0.6 * stage.dice(n, 66))];
  const x = from[0] + (to[0] - from[0]) * gone * far + rocks * Math.sin(age * 3.1 + own) + east * taken; // prettier-ignore
  const y = from[1] + (to[1] - from[1]) * gone * far + rocks * Math.cos(age * 2.3 + own) + south * taken; // prettier-ignore
  if (!stage.sees(x, y)) return;
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const color = COLORS[Math.floor(stage.dice(n, 63) * COLORS.length)]!;
  if (share < 1) {
    const turn = Math.floor(age * 5 + own);
    stage.set(col, row, FALLING[turn % FALLING.length]!, color, On.lit);
  } else if (stage.dice(n, 64) * LIES > age - falls && (over || stage.isFree(col, row)))
    stage.set(
      col,
      row,
      stage.dice(n, 65) < 0.5 ? ',' : "'",
      dimmed(color, 0.12 + 0.2 * rain),
      On.land,
    );
}

/** Petals the visitor set off: from a roof onto the street, or up from an image all round it. */
export type Throw = { at: LngLat; from: number; own: number; to?: { east: number; south: number } };
export const throwIsOver = ({ from }: Throw, time: number) =>
  time - from > FALLS + LIES + HANDFULS.times * HANDFULS.apart;

export function petalsOf(stage: Stage, { at, from, own, to }: Throw, blown = CALM) {
  if (stage.wide > HEAPS) return;
  const age = stage.time - from;
  const [x, y] = stage.spot([at[0], at[1]]);
  if (!to) {
    for (let i = 0; i < 46; i++) {
      const n = own * 977 + i;
      const [way, far] = [stage.dice(n, 56) * 2 * Math.PI, 2 + 8 * stage.dice(n, 57)];
      petal(stage, n, age - 0.25 * stage.dice(n, 55), [x, y], [x + Math.cos(way) * far, y + Math.sin(way) * far], true, blown); // prettier-ignore
    }
    return;
  }
  // The nearest of the street, and a good part of it to either side.
  const { east, south } = to;
  const far = Math.hypot(east, south) || 1;
  for (let hand = 0; hand < HANDFULS.times; hand++)
    for (let i = 0; i < HANDFULS.petals; i++) {
      const n = own * 977 + hand * 97 + i;
      const [out, wide] = [0.8 + 0.5 * stage.dice(n, 56), 9 * (stage.dice(n, 57) - 0.5)];
      petal(
        stage,
        n,
        age - hand * HANDFULS.apart - 0.3 * stage.dice(n, 55),
        [x, y],
        [x + east * out - (south / far) * wide, y + south * out + (east / far) * wide],
        true,
        blown,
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
