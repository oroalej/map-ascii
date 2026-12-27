import { minutesOf, type RuntimeLifeSounds, type WorshipSchedule } from './rhythm';

/** When a city's church bells ring: `life.sounds.bells` and `life.schedules.worship`. */
export type BellHours = Pick<NonNullable<RuntimeLifeSounds['bells']>, 'angelus'> & {
  worship?: readonly WorshipSchedule[] | undefined;
};

/** Seconds into the ringing at which a bell is struck. */
const ANGELUS = [0, 2.2, 4.4, 9, 11.2, 13.4, 18, 20.2, 22.4];
export const SERVICE = [0, 1.7, 3.4, 5.1, 6.8, 8.5, 10.2, 11.9];
/** A bell may start this long after its time. */
const DUE_MINUTES = 2;
/** No two sextons pull alike: one is so much slower than another at the most. */
const PACE = 0.06;

/** Which of these times, minutes past midnight, came no more than `within` minutes ago. */
export const dueAt = (times: readonly number[], minutes: number, within = DUE_MINUTES) =>
  times.find((time) => minutes >= time && minutes - time < within);

/** What is due by this clock, its strokes, and whether they call to a `service`, not to the Angelus. */
export function ringingDue(
  { angelus = [], worship = [] }: BellHours,
  { minutes, weekday }: { minutes: number; weekday: number },
): { time: string; strokes: readonly number[]; service: boolean } | undefined {
  const isDue = (time: string) => dueAt([minutesOf(time)], minutes) !== undefined;
  const prayed = angelus.find(isDue);
  if (prayed) return { time: `${weekday}/${prayed}`, strokes: ANGELUS, service: false };
  for (const { weekdays, times } of worship) {
    const time = weekdays.includes(weekday) ? times.find(isDue) : undefined;
    if (time) return { time: `${weekday}/${time}`, strokes: SERVICE, service: true };
  }
}

/** A number for a building, by its id: whatever is its own goes by it. */
export const numberOf = (id: string) =>
  [...id].reduce((total, c) => (total * 31 + c.charCodeAt(0)) % 9973, 0);

/** The strokes as the bell of this church is pulled. */
export function strokesOf(id: string, strokes: readonly number[]): number[] {
  const pace = 1 + PACE * ((numberOf(id) % 10) / 9 - 0.5);
  return strokes.map((s) => s * pace);
}
