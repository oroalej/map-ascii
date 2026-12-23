/**
 * What kind of walker someone is: an elder, a stroller, someone in a hurry, a family with a child,
 * or, mostly, none of these. Like a driver's temperament it is read from `rank`, which follows a
 * walker through snapshots, seams and adoption, so it needs no state and no random draws.
 */
import { WALKER_KIND } from './config';
import { traitShare } from './gatherer-motion';
import type { Mover } from './simulate';

export type WalkerKind = 'elder' | 'stroller' | 'hurried' | 'family' | 'ordinary';

const KIND_SALT = 7349.813;
const PACE_SALT = 4793.267;
const REST_SALT = 6121.733;

/** A stable place in 0–1; rank 0, the plain resident, sits in the middle. */
function unit(m: Pick<Mover, 'rank'>, salt: number): number {
  const value = m.rank * salt + 0.5;
  return value - Math.floor(value);
}
const within = ([lo, hi]: readonly [number, number], u: number) => lo + (hi - lo) * u;

/** The share of people in a hurry at a city minute: most around the rush, fewest between them. */
export function hurriedShare(minutes?: number): number {
  const { rushAt, ramp, rush, midday, otherwise } = WALKER_KIND.hurried;
  if (minutes === undefined) return otherwise;
  const at = ((minutes % 1440) + 1440) % 1440;
  const [morning, evening] = rushAt;
  const base = at > morning[1] && at < evening[0] ? midday : otherwise;
  let near = 0;
  for (const [from, to] of rushAt)
    near = Math.max(near, 1 - Math.max(0, from - at, at - to) / ramp);
  return base + (rush - base) * Math.max(0, near);
}

type Person = Pick<Mover, 'kind' | 'rank' | 'group'>;

export function walkerKind(m: Person, minutes?: number): WalkerKind {
  if (m.kind !== 'person' || !m.group) return 'ordinary';
  for (const w of m.group) if (w.figure === 'child') return 'family';
  const u = unit(m, KIND_SALT);
  const few = m.group.length <= 2;
  const { elder, stroller } = WALKER_KIND;
  if (few && u < elder.share) return 'elder';
  if (u < elder.share + stroller.share) return 'stroller';
  if (!few || u < 1 - WALKER_KIND.hurried.rush) return 'ordinary';
  return u >= 1 - hurriedShare(minutes) ? 'hurried' : 'ordinary';
}

/** What a walker's looks can tell of them (`PersonLook.kind`): those in a hurry are off to work. */
export function lookKind(m: Person, minutes?: number): 'elder' | 'worker' | undefined {
  const kind = walkerKind(m, minutes);
  return kind === 'elder' ? 'elder' : kind === 'hurried' ? 'worker' : undefined;
}

/** Someone's own walking speed from the one drawn for them: elders and strollers are slower. */
export function ownSpeed(m: Person, speed: number, perMeter = 1): number {
  const kind = walkerKind(m);
  if (kind !== 'elder' && kind !== 'stroller') return speed;
  return Math.max(
    Math.min(speed, WALKER_KIND.slowest * perMeter),
    speed * within(WALKER_KIND[kind].pace, unit(m, PACE_SALT)),
  );
}

/** How much a hurry speeds someone up; well short of running (`RUN`). */
export const hurriedPace = (m: Pick<Mover, 'rank'>): number =>
  within(WALKER_KIND.hurried.pace, unit(m, PACE_SALT));

/** How readily each kind stops or turns back, as a share of what is usual. */
export const pauseShare = (kind: WalkerKind): number =>
  kind === 'elder' || kind === 'stroller' || kind === 'hurried' ? WALKER_KIND[kind].pauses : 1;

/** A family's pace just now, as a share of their own: a child loiters, then they catch up. */
export function familyPace(m: Pick<Mover, 'rank' | 'walked'>): number {
  const { everyM, slowM, slow, catchUpM, catchUp } = WALKER_KIND.family;
  const every = within(everyM, unit(m, PACE_SALT));
  const at = (m.walked ?? 0) / every + unit(m, REST_SALT);
  const metres = (at - Math.floor(at)) * every;
  return metres < slowM ? slow : metres < slowM + catchUpM ? catchUp : 1;
}

/** Seconds an elder rests, having walked from `from` to `to` metres; mostly 0. */
export function elderRest(m: Person, from: number, to: number): number {
  if (to <= from || walkerKind(m) !== 'elder') return 0;
  const { restM, rest } = WALKER_KIND.elder;
  const every = within(restM, unit(m, PACE_SALT)),
    phase = unit(m, REST_SALT);
  const k = Math.floor(to / every + phase);
  return k > Math.floor(from / every + phase) ? within(rest, traitShare(m.rank, k)) : 0;
}
