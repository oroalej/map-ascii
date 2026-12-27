/**
 * What is heard of a church service from outside its doors: the parts of a Mass in their order, each
 * at its time. An impression: the times are rounded, and every service has every part.
 */
import type { Surroundings } from '@atlas/renderer';
import { minutesOf, type LifeSchedules } from '@atlas/shared';
import type { LoopName } from './synth';

/** A service lasts this long, min. */
const SERVICE_MINUTES = 55;
/** The church is full of carols in this month. */
const CAROLS = 12;
/** Lent moves from year to year, but always takes in this month: no Gloria then, and no Alleluia. */
const LENT = 3;

/** The takes of `chant`, by what is sung. */
const CHANTS = { kyrie: 0, gloria: 1, sanctus: 2, agnus: 3, paterNoster: 4, alleluia: 5 } as const;

type Sung = Extract<
  LoopName,
  'hymn' | 'carols' | 'chant' | 'organ' | 'reading' | 'response' | 'peace'
>;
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

type Part = { until: number; turns: readonly Turn[] };
/** What each part of the Mass goes through, over and over, until the minute it ends. */
const PARTS: readonly Part[] = [
  // Everyone stands and sings as the priest walks in.
  { until: 4, turns: [['hymn'], ['organ']] },
  // The greeting, and "Lord, have mercy".
  { until: 7, turns: [['chant', CHANTS.kyrie], ['response'], ['reading'], ['response']] },
  // The Gloria, and the opening prayer.
  { until: 10, turns: [['chant', CHANTS.gloria], ['reading'], ['response'], ['organ']] },
  // A reading and its answer, the psalm, and the Alleluia before the Gospel.
  {
    until: 19,
    turns: [['reading'], ['response'], ['hymn'], ['chant', CHANTS.alleluia], ['reading']],
  },
  // The homily.
  { until: 28, turns: [['reading'], ['hush'], ['reading']] },
  // The Creed, and what everyone prays for.
  { until: 32, turns: [['response'], ['reading']] },
  // The gifts are brought up.
  { until: 36, turns: [['hymn'], ['organ']] },
  // "Holy, holy, holy".
  { until: 38, turns: [['chant', CHANTS.sanctus], ['response'], ['organ']] },
  // The consecration: all kneel, and it is still but for one voice and the small bells.
  { until: 41, turns: [['reading'], ['hush']] },
  // The Our Father, and the priest's prayer after it.
  { until: 43, turns: [['chant', CHANTS.paterNoster], ['response'], ['reading']] },
  // Everyone turns to their neighbors.
  { until: 45, turns: [['peace'], ['response']] },
  // "Lamb of God".
  { until: 47, turns: [['chant', CHANTS.agnus], ['response'], ['organ']] },
  // Communion.
  { until: 52, turns: [['hymn'], ['organ']] },
  // The blessing, and the last hymn.
  { until: SERVICE_MINUTES, turns: [['response'], ['hymn'], ['hymn']] },
];

/** After the last minute what has begun is still sung to its end, this many minutes at most. */
const LAST_NOTES = 1;

/** How long the service that is on has lasted, min, by the pack's times. */
export function sinceService(
  { minutes, weekday }: Pick<Surroundings, 'minutes' | 'weekday'>,
  schedules?: LifeSchedules,
): number | undefined {
  for (const { weekdays, times } of schedules?.worship ?? []) {
    if (!weekdays.includes(weekday)) continue;
    for (const time of times) {
      const since = minutes - minutesOf(time);
      if (since >= 0 && since < SERVICE_MINUTES + LAST_NOTES) return since;
    }
  }
}

/**
 * When the altar servers ring their small bells, min into it: shortly before the consecration, and as
 * the host and then the chalice is raised.
 */
export const ALTAR_BELLS = [38.3, 39.3, 40.3] as const;

const partAt = (since: number) => PARTS.find(({ until }) => since < until);

/** What is sung, played or said now. */
export type Rite = {
  name: Sung;
  /** Which take of it, if only one will do; `ending` once whoever comes only hears the next one. */
  turn: { take?: number; ending: boolean };
};

/**
 * The service the visitor listens to. What has begun is heard to its end, also when the clock has
 * moved on to the next part, and only then comes what is due by then. The turns follow real seconds,
 * so they go on where the map's clock stands still.
 */
export class Mass {
  private now: { part: Part; index: number; began: number } | undefined;

  /** Nobody hears it any more: whoever comes back hears the first thing of what is due by then. */
  leave() {
    this.now = undefined;
  }

  /** What is heard `since` minutes into the service, `seconds` into the sound. */
  step(since: number, month: number, seconds: number): Rite | undefined {
    const { now } = this;
    if (!now || seconds - now.began >= EVERY[now.part.turns[now.index]![0]]) {
      const part = partAt(since);
      if (!part) {
        this.leave();
        return;
      }
      const index = part === now?.part ? (now.index + 1) % part.turns.length : 0;
      this.now = { part, index, began: seconds };
    }
    const { part, index, began } = this.now!;
    const [name, take] = part.turns[index]!;
    if (name === 'hush') return;
    const ending = seconds - began >= DOORS;
    const joyful = name === 'chant' && (take === CHANTS.gloria || take === CHANTS.alleluia);
    if (joyful && month === LENT) return { name: 'response', turn: { ending } };
    return {
      name: name === 'hymn' && month === CAROLS ? 'carols' : name,
      turn: { ending, ...(take !== undefined && { take }) },
    };
  }
}
