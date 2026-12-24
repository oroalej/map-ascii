/**
 * What is heard of a church service from outside its doors: the parts of a Mass in their order, each
 * at its time. An impression: the times are rounded, and every service has every part.
 */
import type { Surroundings } from '@atlas/renderer';
import { minutesOf, type LifeSchedules } from '@atlas/shared';
import type { RecordedLoop } from './synth';

/** A service lasts this long, min. */
const SERVICE_MINUTES = 55;
/** The church is full of carols in this month. */
const CAROLS = 12;

type Sung = 'hymn' | RecordedLoop;
/** One turn: what is heard, and which take of it, where only one will do. */
type Turn = readonly [name: Sung | 'hush', take?: number];

/** Every how many seconds each may begin: longer than the longest of its takes, and a breath. */
const EVERY: Record<Turn[0], number> = {
  hymn: 42,
  carols: 42,
  chant: 40,
  organ: 38,
  reading: 24,
  response: 22,
  peace: 18,
  hush: 12,
};
/** Whoever comes this late into it, s, waits for the next one: shorter than any take. */
const DOORS = 8;

/** What each part of the Mass goes through, over and over, until the minute it ends. */
const PARTS: readonly { until: number; turns: readonly Turn[]; bells?: true }[] = [
  // Everyone stands and sings as the priest walks in.
  { until: 4, turns: [['hymn'], ['organ']] },
  // The greeting, and "Lord, have mercy".
  { until: 7, turns: [['chant', 0], ['response']] },
  // The Gloria.
  { until: 10, turns: [['chant', 1], ['response']] },
  // The readings, each with its answer, and the psalm between them.
  { until: 19, turns: [['reading'], ['response'], ['reading'], ['hymn']] },
  // The homily.
  { until: 28, turns: [['reading'], ['hush'], ['reading']] },
  // The Creed, and what everyone prays for.
  { until: 32, turns: [['response'], ['reading']] },
  // The gifts are brought up.
  { until: 36, turns: [['hymn'], ['organ']] },
  // "Holy, holy, holy".
  { until: 38, turns: [['chant', 2], ['response']] },
  // The consecration: all kneel, and it is still but for one voice and the small bells.
  { until: 41, turns: [['reading'], ['hush']], bells: true },
  // The Our Father.
  { until: 43, turns: [['response'], ['chant', 2]] },
  // Everyone turns to their neighbors.
  { until: 45, turns: [['peace'], ['response']] },
  // "Lamb of God".
  { until: 47, turns: [['chant', 3], ['response']] },
  // Communion.
  { until: 52, turns: [['hymn'], ['organ']] },
  // The blessing, and the last hymn.
  { until: SERVICE_MINUTES, turns: [['response'], ['hymn'], ['hymn']] },
];

/** How long the service that is on has lasted, min, by the pack's times. */
export function sinceService(
  { minutes, weekday }: Pick<Surroundings, 'minutes' | 'weekday'>,
  schedules?: LifeSchedules,
): number | undefined {
  for (const { weekdays, times } of schedules?.worship ?? []) {
    if (!weekdays.includes(weekday)) continue;
    for (const time of times) {
      const since = minutes - minutesOf(time);
      if (since >= 0 && since < SERVICE_MINUTES) return since;
    }
  }
}

export type Rite = {
  /** What is sung, played or said now, if anything. */
  name?: Sung;
  /** Which take of it, if only one will do; `ending` once whoever comes only hears the next one. */
  turn?: { take?: number; ending: boolean };
  /** The altar servers ring their bells now and then. */
  bells: boolean;
};

/** What is heard `since` minutes into a service, `seconds` into the sound. */
export function riteAt(since: number, month: number, seconds: number): Rite {
  const { turns, bells = false } = PARTS.find(({ until }) => since < until) ?? PARTS.at(-1)!;
  const round = turns.reduce((sum, [name]) => sum + EVERY[name], 0);
  let into = seconds % round;
  for (const [name, take] of turns) {
    if (into >= EVERY[name]) {
      into -= EVERY[name];
      continue;
    }
    if (name === 'hush') break;
    const sung = name === 'hymn' && month === CAROLS ? 'carols' : name;
    return {
      name: sung,
      turn: { ending: into >= DOORS, ...(take !== undefined && { take }) },
      bells,
    };
  }
  return { bells };
}
