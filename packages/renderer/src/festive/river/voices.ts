/** What the river's procession says and feels, and what is heard of it (bubbles.ts, `FestiveSound`). */
import type { EmojiMood } from '@atlas/shared';
import { hashString, sample } from '../../life/random';
import type { FestiveBubble } from '../bubbles';
import type { FestiveFrame, FestiveSound, LngLat } from '../types';
import type { Hull } from './fleet';

/** How long one shows, s; and now and then somebody has one by themselves, once in so many s. */
const SHOWS = 3.6,
  EVERY = 8;
/** Those who tow answer the barge a moment later, s. */
const ANSWERS = 0.9;
const MOODS: readonly EmojiMood[] = ['pray', 'moved', 'pray', 'wave'];

/** What a visitor did last: a candle set out, the barge greeted, or one of the boats. */
export type Done = {
  candle?: { at: LngLat; from: number; own: number } | undefined;
  cheer?: { from: number; own: number } | undefined;
  /** One of a visitor's candles that has gone out by itself. */
  out?: { at: LngLat; from: number; own: number; gale: boolean } | undefined;
  boat?: { hull: string; from: number; own: number } | undefined;
};
/** How near the barge nobody speaks up by themselves where it stands up, m. */
const BESIDE = 13;
const metersOf = (a: LngLat, b: LngLat) =>
  Math.hypot((a[0] - b[0]) * Math.cos((b[1] * Math.PI) / 180), a[1] - b[1]) * 111_320;
const shows = (since: number) => since >= 0 && since < SHOWS;

/** So high up is what is said on the barge, m: over its canopy (festive/stand/pagoda.ts). */
const OVER = 8.8;

/** What is said on a boat of its kind: the crews who tow call out, and others pray or wave. */
function saidOn({ of, n, at }: Hull, id: string, turn: number): FestiveBubble {
  if (of === 'barge') return { id, at, topic: 'fluvial', turn, high: OVER };
  if (of === 'towing') return { id, at, topic: 'paddlers', turn };
  return { id, at, mood: MOODS[(n + turn) % MOODS.length]! };
}

function nearest(hulls: readonly Hull[], [lng, lat]: LngLat) {
  const far = ({ at }: Hull) => Math.hypot(at[0] - lng, at[1] - lat);
  return hulls.reduce<Hull | undefined>((best, one) => (best && far(best) <= far(one) ? best : one), undefined); // prettier-ignore
}

export function voicesOf(
  { time, bounds: [west, south, east, north], stands }: FestiveFrame,
  hulls: readonly Hull[],
  { candle, cheer, boat, out: gone }: Done,
): FestiveBubble[] {
  const out: FestiveBubble[] = [];
  if (candle && shows(time - candle.from)) {
    const { at, own } = candle;
    const id = `candle-${own}`;
    const lies = { id, at, high: 0 };
    // Most say a word with it, and some only pray.
    out.push(own % 3 === 0 ? { ...lies, mood: 'pray' } : { ...lies, topic: 'river-candle', turn: own - 1 }); // prettier-ignore
  }
  // The wind has blown it out, or the rain.
  if (gone && shows(time - gone.from)) out.push({ id: `out-${gone.own}`, at: gone.at, high: 0, mood: gone.gale ? 'windy' : 'rained' }); // prettier-ignore
  if (boat && shows(time - boat.from)) {
    const hull = hulls.find(({ name }) => name === boat.hull);
    if (hull) out.push(saidOn(hull, `boat-${boat.own}`, boat.own));
  }
  if (cheer && shows(time - cheer.from)) {
    const barge = hulls.find(({ of }) => of === 'barge');
    if (barge) out.push(saidOn(barge, `barge-${cheer.own}`, cheer.own - 1));
  }
  if (cheer && shows(time - cheer.from - ANSWERS)) {
    const barge = hulls.find(({ of }) => of === 'barge');
    const small =
      barge &&
      nearest(
        hulls.filter(({ of }) => of === 'small'),
        barge.at,
      );
    [hulls.find(({ of, n }) => of === 'towing' && !n), small].forEach((hull, n) => {
      if (hull) out.push(saidOn(hull, `answer-${cheer.own}-${n}`, cheer.own));
    });
  }
  if (out.length) return out;
  // Nobody was asked: one of those on the screen speaks up.
  const turn = Math.floor(time / EVERY);
  if (time - turn * EVERY >= SHOWS) return out;
  let first: Hull | undefined;
  let least = Infinity;
  const barge = stands && hulls.find(({ of }) => of === 'barge');
  for (const hull of hulls) {
    const [lng, lat] = hull.at;
    // Where the barge stands up a bubble right beside it would be in front of the images.
    if (barge && metersOf(hull.at, barge.at) < BESIDE) continue;
    if (lng < west || lng > east || lat < south || lat > north) continue;
    const drawn = sample(hashString(hull.name), turn, 43);
    if (drawn >= least) continue;
    least = drawn;
    first = hull;
  }
  if (first) out.push({ ...saidOn(first, `turn-${turn}-${first.name}`, turn), own: true });
  return out;
}

/** The water at the nearest hull. */
export function heardOf(
  { bounds: [west, south, east, north] }: FestiveFrame,
  hulls: readonly Hull[],
): FestiveSound[] {
  const near = nearest(hulls, [(west + east) / 2, (south + north) / 2]);
  return near ? [{ of: 'river-hulls', lng: near.at[0], lat: near.at[1] }] : [];
}
