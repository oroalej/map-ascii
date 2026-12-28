/**
 * Some of what a click sets off has an hour of its own (SPEC.md §4 "Set off"): school lets out in the
 * afternoon of a school day, and nobody flies a kite at night. Then the map goes to the next such moment
 * first. Which moment it shows is up to the app (`LifeSettings`), so that its menu shows it too; here it
 * is asked for, and what the click does waits until the map is there.
 */
import { endReplay } from './events';
import type { AtlasState } from './state';

/** An hour, min past midnight, and the day (since 1970-01-01) and the month, where they aren't today's. */
export type Moment = { minutes: number; day?: number; month?: number };

export const JUMP = {
  /** Once the map shows it, the streets have so long to fill, s; and it is given up after so long. */
  settles: 1.4,
  patience: 8,
} as const;

export class JumpState {
  waits:
    | { to: Moment; since: number; asked?: boolean; there?: number; does: (now: number) => void }
    | undefined;
  /** What comes a little later. */
  later: { from: number; does: (now: number) => void }[] = [];
  clear() {
    this.waits = undefined;
    this.later = [];
  }
}

const isThere = ({ day }: AtlasState, { minutes, day: date }: Moment) =>
  Math.abs(day.cityMinutes - minutes) < 0.5 &&
  (date === undefined || day.folkloreDate.epochDay === date);

/** Whether the app has set that moment. */
const asksFor = ({ life }: AtlasState, { minutes, day }: Moment) =>
  life.time === minutes && (day === undefined || life.day === day);

/** Has `does` follow once the map shows `to`: of several clicks meanwhile that of the last one. */
export function jump(atlas: AtlasState, to: Moment, now: number, does: (now: number) => void) {
  // The replay of an event has an hour of its own.
  endReplay(atlas);
  atlas.jumps.waits = { to, since: now, does };
}

/** Has what waits happen once the map is there, and says so where it never gets there, or the visitor goes elsewhere. */
export function stepJump(
  atlas: AtlasState,
  now: number,
  lost?: (said: 'none' | 'dropped') => void,
) {
  // prettier-ignore
  const { jumps } = atlas;
  if (jumps.later.length) {
    const due = jumps.later.filter(({ from }) => from <= now);
    jumps.later = jumps.later.filter(({ from }) => from > now);
    for (const { does } of due) does(now);
  }
  const { waits } = jumps;
  if (!waits) return;
  // Whoever picks another hour or month meanwhile wants that, and not what they clicked before.
  if (asksFor(atlas, waits.to)) waits.asked = true;
  else if (waits.asked) {
    jumps.waits = undefined;
    return lost?.('dropped');
  }
  if (!isThere(atlas, waits.to)) {
    if (now - waits.since <= 1000 * JUMP.patience) return;
    jumps.waits = undefined;
    return lost?.('none');
  }
  waits.there ??= now;
  if (now - waits.there < 1000 * JUMP.settles) return;
  jumps.waits = undefined;
  waits.does(now);
}
