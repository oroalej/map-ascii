/**
 * The course of a flag ceremony, s from its first bell: they line up by class, stand still, the flag
 * goes up, they pledge, somebody speaks, and then class after class walks in (the city brief has the
 * sources; how long each takes is illustrative). By the city's clock it takes as long as it does; at an
 * hour that the map only shows, it goes round and round, and faster.
 */
export type Phase = 'gathers' | 'hushes' | 'raises' | 'pledges' | 'listens' | 'streams' | 'over';
export type Course = {
  /** When each phase begins, and when all of it is over. */
  hushes: number;
  raises: number;
  pledges: number;
  listens: number;
  streams: number;
  over: number;
  /** How fast they walk at least, m/s. */
  pace: number;
  /** After how long it begins again. */
  again?: number;
};
export const LIVE: Course = {
  ...{ hushes: 440, raises: 465, pledges: 540, listens: 630, streams: 900, over: 1140 },
  pace: 1.25,
};
export const REPLAY: Course = {
  ...{ hushes: 17, raises: 21, pledges: 47, listens: 63, streams: 73, over: 103 },
  ...{ pace: 2.4, again: 107 },
};
/** From where on it is shown first, there: most of them stand already. */
export const OPENS = 11;

/** Minutes around the time of the flag in which there is something to see. */
export const CEREMONY = { before: 8, after: 11.5 } as const;

/** Which course, and how far it is, s: `since` the flag began to rise by the clock, or since it was first looked at. */
export function courseAt(since: number | undefined, looked: number): readonly [Course, number] {
  if (since !== undefined) return [LIVE, since + LIVE.raises];
  return [REPLAY, (looked + OPENS) % REPLAY.again!];
}
const ORDER = ['streams', 'listens', 'pledges', 'raises', 'hushes'] as const;
export function phaseAt(course: Course, at: number): Phase {
  if (at < 0 || at >= course.over) return 'over';
  return ORDER.find((phase) => at >= course[phase]) ?? 'gathers';
}
