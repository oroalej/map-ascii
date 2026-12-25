/** How many are out among the graves by the day and the hour, and what they have left there. */
import { curveAt } from '@atlas/shared';
import { clamp, ease } from '../../scenes/stage';
import type { FestiveFrame } from '../types';

/** Candles outlast whoever lit them by so many hours, fewer and fewer of them. */
const BURN_H = 7;
/** What share of the season's best day the eve has, and its last day. */
const EVE = 0.5,
  END = 0.8;
/** One day turns into the next from so many minutes before midnight until as many after it. */
const TURNS = 60;
/** A few are still burning at dawn, whatever the hour. */
const LAST = 0.16;
/** The hours of the eve in which the graves are cleaned and painted. */
const WORK = { from: 6.5 * 60, to: 17 * 60 };
/** And what share of the families is at it all that time: their hours are those of the feast. */
const HANDS = 0.42;

export type Hour = {
  /** What share of the graves has candles burning. */
  lit: number;
  /** What share of the families is there. */
  folk: number;
  /** What share of the graves is painted and has its flowers. */
  dressed: number;
  /** Whether they are still at it: it is the eve. */
  eve: boolean;
  night: number;
  minutes: number;
  /** How far they have taken cover from the rain and from the storm, and how wet the paths are, 0-1. */
  cover: number;
  gale: number;
  wet: number;
};
/** How many of the families stay away in the rain, and how many more in a storm. */
const AWAY = { rain: 0.32, storm: 0.13 };

const peaks = new WeakMap<object, number>();
/** When most of them are there, minutes past midnight. */
function peakOf(hours: NonNullable<NonNullable<FestiveFrame['season']>['visitors']>['hours']) {
  let peak = peaks.get(hours);
  if (peak === undefined) {
    peak = [...hours].sort((a, b) => b[1] - a[1])[0]![0] * 60;
    peaks.set(hours, peak);
  }
  return peak;
}

export function hourOf(frame: FestiveFrame): Hour {
  const { season, preview, night, month, day } = frame;
  const { cover, gale, wet } = frame.weather;
  const stay = 1 - AWAY.rain * cover - AWAY.storm * gale;
  const { window, visitors, candles } = season!;
  const hours = visitors?.hours;
  const from = 'from' in window ? window.from : undefined;
  const to = 'to' in window ? window.to : undefined;
  /** Whether it is that day, or was so many days ago. */
  const is = (at: typeof from, ago = 0) => {
    const then = new Date(Date.UTC(2000, month - 1, day - ago));
    return at?.month === then.getUTCMonth() + 1 && at.day === then.getUTCDate();
  };
  const eve = !preview && is(from) && !is(to);
  // Whoever picks the season wants to see it: by night at its best hour.
  const minutes = preview && night > 0.5 && hours ? peakOf(hours) : frame.minutes;
  /** How much of its best day the one `ago` has: none before the eve; the last goes on as it was. */
  const dayOf = (ago: number) => {
    if (preview) return 1;
    if (ago > 0 && is(from)) return 0;
    if (is(to, ago) || (ago < 0 && is(to))) return END;
    return is(from, ago) ? EVE : 1;
  };
  const [yesterday, today, tomorrow] = [dayOf(1), dayOf(0), dayOf(-1)];
  /** The same at a minute of today, or of yesterday if below 0. */
  const share = (at: number) => {
    const turned = (midnight: number) => clamp((at - midnight + TURNS) / (2 * TURNS));
    const from = yesterday + (today - yesterday) * turned(0);
    return from + (tomorrow - today) * turned(1440);
  };
  const there = (at: number) => share(at) * (hours ? curveAt(hours, (at + 1440) % 1440) : 1);
  // Those that are left at dawn are the evening's before.
  let left = LAST * share(minutes - 12 * 60);
  for (let h = 0; h < BURN_H; h++)
    left = Math.max(left, there(minutes - h * 60) * (1 - h / BURN_H));
  const works = eve && minutes > WORK.from && minutes < WORK.to;
  return {
    // In the sun most of them wait for the evening.
    lit: (candles?.share ?? 0) * left * (0.25 + 0.75 * ease(0.1, 0.7, night)),
    folk: (works ? Math.max(HANDS, there(minutes)) : there(minutes)) * stay,
    dressed: eve ? 0.1 + 0.75 * clamp((minutes - WORK.from) / (WORK.to - WORK.from)) : 0.85,
    eve: works,
    ...{ night, minutes, cover, gale, wet },
  };
}
