/** What the shows of a season share (shows.ts): what each is told, and scraps of paper and light. */
import type { RuntimeSeasonShow } from '@atlas/shared';
import { mix, On, type Ink, type Stage } from '../../../scenes/stage';
import type { FestiveFrame, LngLat } from '../../types';
import { RIDES } from '../rides';

export type Now = {
  frame: FestiveFrame;
  /** Since the last click on it, s, and where that was, in m on the stage. */
  since: number;
  at: readonly [x: number, y: number];
  /** Its own clock, for whoever walks: they stand still in a storm. */
  walked: number;
};
/** What a show has put up against the rain. */
export type Dry = { umbrellas?: number; canvas?: boolean };
/** Draws one, and says whether a place on the stage is on it, where one hears it, and where else somebody of it is. */
export type Shows = (
  stage: Stage,
  show: RuntimeSeasonShow,
  now: Now,
) => { hit: (x: number, y: number) => boolean; heard: LngLat; others: LngLat } & Dry;

const UNIT = 111_319.49;
/** Where one is on a path after so many m; it goes round and round. */
export function along(path: readonly LngLat[], gone: number): LngLat {
  const [first] = path;
  const slim = Math.cos((first![1] * Math.PI) / 180);
  const longs = path.slice(1).map((b, i) => Math.hypot((b[0] - path[i]![0]) * slim, b[1] - path[i]![1]) * UNIT); // prettier-ignore
  const all = longs.reduce((sum, long) => sum + long, 0);
  let left = ((gone % all) + all) % all;
  for (const [i, long] of longs.entries()) {
    if (left <= long) {
      const [a, b] = [path[i]!, path[i + 1]!];
      const share = left / (long || 1);
      return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    }
    left -= long;
  }
  return first!;
}

/** So many meters east and south of a place. */
export const beside = ([lng, lat]: LngLat, east: number, south: number): LngLat => [
  lng + east / (UNIT * Math.cos((lat * Math.PI) / 180)),
  lat - south / UNIT,
];

export const COLORS: readonly Ink[] = [RIDES.red, RIDES.gold, RIDES.blue, RIDES.pink, RIDES.green, 0xffffff]; // prettier-ignore
/** Scraps of paper thrown up at a place, `age` s ago: they fly apart and come down with the wind. */
export function confetti(
  stage: Stage,
  { x, y, reach, many, age, seed }: { x: number; y: number; reach: number; many: number; age: number; seed: number }, // prettier-ignore
  [wx, wy]: readonly [number, number] = [0, 0],
) {
  if (!stage.sees(x, y, reach * 1.6)) return;
  stage.aloft = true;
  for (let i = 0; i < many; i++) {
    const n = (seed * 128 + i) & 0xffff;
    const own = age - 0.35 * stage.dice(n, 84);
    if (own < 0 || own > 2.2 + 2.4 * stage.dice(n, 85)) continue;
    const a = stage.dice(n, 86) * 2 * Math.PI;
    const out = reach * (0.25 + 0.75 * stage.dice(n, 87)) * (1 - Math.exp(-own * 2.2));
    const ink = COLORS[n % COLORS.length]!;
    stage.mark(
      x + Math.cos(a) * out + wx * own * 0.8 + 0.4 * Math.sin(own * 5 + i),
      y + Math.sin(a) * out + wy * own * 0.8,
      "*'`*,"[(i + Math.floor(own * 5)) % 5]!,
      mix(ink, 0xffffff, own < 0.4 ? 0.6 : 0.1),
      On.lit,
    );
  }
  stage.aloft = false;
}
