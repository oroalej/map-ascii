/** What the river's procession says and feels, and what is heard of it (bubbles.ts, `FestiveSound`). */
import type { EmojiMood } from '@atlas/shared';
import { hashString, sample } from '../../life/random';
import type { FestiveBubble } from '../bubbles';
import type { FestiveFrame, FestiveSound, LngLat } from '../types';
import { sings } from './boats';
import type { Hull } from './fleet';

/** How long one shows, s; and now and then somebody has one by themselves, once in so many s. */
const SHOWS = 3.6,
  EVERY = 8;
/** Those who tow answer the barge a moment later, s. */
const ANSWERS = 0.9;
const MOODS: readonly EmojiMood[] = ['pray', 'moved', 'wave', 'photo', 'star'];

/** What a visitor did last: a candle set out, the barge greeted, or one of the boats. */
export type Done = {
  candle?: { at: LngLat; from: number; own: number } | undefined;
  cheer?: { from: number; own: number } | undefined;
  boat?: { hull: string; from: number; own: number } | undefined;
};
const shows = (since: number) => since >= 0 && since < SHOWS;

/** What is said on a boat of its kind: the crews who tow call out, a choir sings, others feel. */
function saidOn({ of, n, at }: Hull, id: string, turn: number): FestiveBubble {
  if (of === 'barge') return { id, at, topic: 'fluvial', turn };
  if (of === 'towing') return { id, at, topic: 'paddlers', turn };
  if (of === 'behind' && sings(n)) return { id, at, mood: 'music' };
  return { id, at, mood: MOODS[(n + turn) % MOODS.length]! };
}

export function voicesOf(
  { time, bounds: [west, south, east, north] }: FestiveFrame,
  hulls: readonly Hull[],
  { candle, cheer, boat }: Done,
): FestiveBubble[] {
  const out: FestiveBubble[] = [];
  if (candle && shows(time - candle.from)) {
    const { at, own } = candle;
    const id = `candle-${own}`;
    // Most say a word with it, and some only pray.
    out.push(own % 3 === 0 ? { id, at, mood: 'pray' } : { id, at, topic: 'river-candle', turn: own - 1 }); // prettier-ignore
  }
  if (boat && shows(time - boat.from)) {
    const hull = hulls.find(({ name }) => name === boat.hull);
    if (hull) out.push(saidOn(hull, `boat-${boat.own}`, boat.own));
  }
  if (cheer && shows(time - cheer.from)) {
    const barge = hulls.find(({ of }) => of === 'barge');
    if (barge) out.push(saidOn(barge, `barge-${cheer.own}`, cheer.own - 1));
  }
  if (cheer && shows(time - cheer.from - ANSWERS))
    for (const [n, of] of [
      [0, 'towing'],
      [1, 'behind'],
    ] as const) {
      // prettier-ignore
      const hull = hulls.find((one) => one.of === of && one.n === n);
      if (hull) out.push(saidOn(hull, `answer-${cheer.own}-${n}`, cheer.own));
    }
  if (out.length) return out;
  // Nobody was asked: one of those on the screen speaks up.
  const turn = Math.floor(time / EVERY);
  if (time - turn * EVERY >= SHOWS) return out;
  let first: Hull | undefined;
  let least = Infinity;
  for (const hull of hulls) {
    const [lng, lat] = hull.at;
    if (lng < west || lng > east || lat < south || lat > north) continue;
    const drawn = sample(hashString(hull.name), turn, 43);
    if (drawn >= least) continue;
    least = drawn;
    first = hull;
  }
  if (first) out.push(saidOn(first, `turn-${turn}-${first.name}`, turn));
  return out;
}

/** The water at the nearest hull, and the nearest of those who sing. */
export function heardOf(
  { bounds: [west, south, east, north] }: FestiveFrame,
  hulls: readonly Hull[],
): FestiveSound[] {
  // prettier-ignore
  const [lng, lat] = [(west + east) / 2, (south + north) / 2];
  const far = ({ at }: Hull) => Math.hypot(at[0] - lng, at[1] - lat);
  const nearest = (among: readonly Hull[]) =>
    among.reduce<Hull | undefined>((best, one) => (best && far(best) <= far(one) ? best : one), undefined); // prettier-ignore
  const near = nearest(hulls);
  const choir = nearest(hulls.filter(({ of, n }) => of === 'behind' && sings(n)));
  const out: FestiveSound[] = [];
  if (near) out.push({ of: 'river-hulls', lng: near.at[0], lat: near.at[1] });
  if (choir) out.push({ of: 'river-hymn', lng: choir.at[0], lat: choir.at[1] });
  return out;
}
