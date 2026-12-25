/** Which of a Christmas's customs are on at the city's hour. */
import { occurrence, seasonContains, type MonthDay, type SeasonChristmas } from '@atlas/shared';
import type { FestiveFrame } from '../types';

/** How long before a dawn Mass they set out, and how long after it the last are home, min. */
const COMES = 45,
  LEAVES = 40;

export type Hours = {
  /** Children sing from gate to gate. */
  carols: boolean;
  /** The dawn Mass: they come, are at it, or go home, and how much of that has gone, 0-1. */
  dawn?: { part: 'comes' | 'prays' | 'leaves'; gone: number } | undefined;
  /** They dance round the plaza's tree. */
  pastoras: boolean;
  /** Families sit at their tables outside. */
  feast: boolean;
};

const within = (now: number, [from, to]: readonly [number, number]) =>
  from <= to ? now >= from && now < to : now >= from || now < to;
const dayOf = ({ month, day }: MonthDay) => month * 100 + day;

export function hoursOf(
  { minutes, month, day, preview, night, season }: FestiveFrame,
  of: SeasonChristmas,
): Hours {
  // prettier-ignore
  const today = dayOf({ month, day });
  // Whoever only picked the season sees all that its own days have: a season that includes this one may
  // have only a few of them.
  const window = season?.window;
  const shows = (date: MonthDay) =>
    preview && (!window || seasonContains(window, 2000, occurrence(2000, date)!));
  let dawn: Hours['dawn'];
  const { mass, from, to } = of.dawn ?? {};
  if (
    mass &&
    from &&
    to &&
    (shows(from) || (!preview && today >= dayOf(from) && today <= dayOf(to)))
  ) {
    const [starts, ends] = mass;
    if (within(minutes, [starts - COMES, starts]))
      dawn = { part: 'comes', gone: (minutes - starts + COMES) / COMES };
    else if (within(minutes, [starts, ends]))
      dawn = { part: 'prays', gone: (minutes - starts) / (ends - starts) };
    else if (within(minutes, [ends, ends + LEAVES]))
      dawn = { part: 'leaves', gone: (minutes - ends) / LEAVES };
  }
  let feast = false;
  if (of.feast && !dawn) {
    const [from, to] = of.feast.hours;
    // It goes on past midnight, into the day after.
    const eve = new Date(Date.UTC(2000, month - 1, day - Number(from > to && minutes < to)));
    const isEve =
      dayOf({ month: eve.getUTCMonth() + 1, day: eve.getUTCDate() }) === dayOf(of.feast.eve);
    // Somebody who only picked the season sees it from nightfall on.
    feast = preview
      ? shows(of.feast.eve) && ((night > 0.5 && minutes > 60 * 12) || minutes < to)
      : isEve && within(minutes, [from, to]);
  }
  // Whoever only picked the season sees them all day.
  const pastoras = !!of.pastoras && (within(minutes, of.pastoras.hours) || (preview && minutes > 7 * 60)); // prettier-ignore
  return { carols: !!of.carolers && within(minutes, of.carolers.hours), dawn, pastoras, feast };
}
