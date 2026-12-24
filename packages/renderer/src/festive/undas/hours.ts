/** How many are out among the graves by the day and the hour, and what they have left there. */
import { curveAt } from '@atlas/shared';
import { clamp, ease } from '../../scenes/stage';
import type { FestiveFrame } from '../types';

/** Candles outlast whoever lit them by so many hours, fewer and fewer of them. */
const BURN_H = 7;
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
};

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
  const { window, visitors, candles } = season!;
  const hours = visitors?.hours;
  const from = 'from' in window ? window.from : undefined;
  const to = 'to' in window ? window.to : undefined;
  const is = (at: typeof from) => at?.month === month && at.day === day;
  const eve = !preview && is(from) && !is(to);
  // Whoever picks the season wants to see it: by night at its best hour.
  const minutes = preview && night > 0.5 && hours ? peakOf(hours) : frame.minutes;
  const share = eve ? 0.5 : !preview && is(to) ? 0.8 : 1;
  const there = (at: number) => (hours ? curveAt(hours, (at + 1440) % 1440) : 1);
  let left = LAST;
  for (let h = 0; h < BURN_H; h++)
    left = Math.max(left, there(minutes - h * 60) * (1 - h / BURN_H));
  const works = eve && minutes > WORK.from && minutes < WORK.to;
  return {
    // In the sun most of them wait for the evening.
    lit: (candles?.share ?? 0) * share * left * (0.25 + 0.75 * ease(0.1, 0.7, night)),
    folk: works ? Math.max(HANDS, share * there(minutes)) : share * there(minutes),
    dressed: eve ? 0.1 + 0.65 * clamp((minutes - WORK.from) / (WORK.to - WORK.from)) : 0.85,
    eve: works,
    night,
    minutes,
  };
}
