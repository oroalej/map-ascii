/**
 * When the mud that rain washes off the mountain reaches a place, and how long it stays (SPEC.md §4
 * "Muddy river"): the creeks turn first, the city's river a while later, in streaks and then all of
 * it, and it clears from the mountain down once the rain is over.
 */
import { mixedPart, type SiltReach, type SiltWater } from '@atlas/shared';

/** Seconds, but for the first. A real river takes hours to come and days to clear. */
export const MUD = {
  /** How much slower it gets the further it has come: it crawls through the plain. */
  slows: 3,
  /** After so long the first of it leaves the mountain, and after so much longer it is in the city. */
  onset: 14,
  way: 45,
  /** No place waits longer than that. */
  most: 100,
  /** Clear water turns, and clears. */
  turns: 24,
  settles: 210,
} as const;

/** A time that it rained on the mountain, seconds of the real clock; `until` is `Infinity` while it does. */
export type Fall = { from: number; until: number };

/** How long after its start such water arrives, by how far it has come, in ways to the city. */
export const lagOf = (ways: number) => Math.min(MUD.most, MUD.way * Math.max(0, ways) ** MUD.slows);

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
/** How muddy a river's water is so many ways from the mountain, 0–1. */
export const mudAt = (falls: readonly Fall[], seconds: number, ways: number): number =>
  falls.reduce((most, { from, until }) => {
    const lag = lagOf(ways);
    const come = smooth((seconds - from - MUD.onset - lag) / MUD.turns);
    return Math.max(most, come * (1 - smooth((seconds - until - lag) / MUD.settles)));
  }, 0);

/**
 * The falls whose mud is still about: those `now`, and those that were known `before`, which are over
 * by now unless they are given again.
 */
export function fallsAt(before: readonly Fall[], now: readonly Fall[], seconds: number): Fall[] {
  return [...before.map(({ from, until }) => ({ from, until: Math.min(until, seconds) })), ...now]
    .filter(({ from, until }) => from <= seconds && seconds - until < MUD.most + MUD.settles)
    .sort((a, b) => a.from - b.from)
    .reduce<Fall[]>((all, fall) => {
      const last = all.at(-1);
      // One that starts before the last is over only keeps that going.
      if (!last || fall.from > last.until) return [...all, { ...fall }];
      last.until = Math.max(last.until, fall.until);
      return all;
    }, []);
}

/** The muddiest water in a reach, so far down it, where one `way` is so many m. */
export function mudIn(
  { own, joins }: SiltReach,
  along: number,
  way: number,
  falls: readonly Fall[],
  seconds: number,
): number {
  const of = (water: SiltWater | undefined, share: number) =>
    water ? water.part * share * mudAt(falls, seconds, (water.from + along) / way) : 0;
  return Math.max(of(own, 1), of(joins, mixedPart(joins?.share ?? 1)));
}
