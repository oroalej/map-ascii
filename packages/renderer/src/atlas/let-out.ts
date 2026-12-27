/**
 * A school or a church that a visitor lets out with a click (SPEC.md §4 "Set off"): its bell rings and
 * everyone comes out (life/crowds/let-out.ts). When nobody is inside, the map goes to the end of the next
 * school day or the next service first.
 */
import {
  DEFAULT_SCHOOL,
  epochDay,
  hasClasses,
  minutesOf,
  schoolDay,
  tileToLngLat,
} from '@atlas/shared';
import type { LetOutKind } from '../life/crowds/let-out';
import { MASS } from '../life/crowds/mass';
import { PLACE_STRIDE, placeCode } from '../life/geometry';
import { lngLatToTile } from '../raster/tile-space';
import { EXTENT, metersPerUnit } from '../raster/geometry';
import { feelAt } from './answers';
import { cityTime } from '../life/clock';
import { jump, type Moment } from './jump';
import { streetsAround } from './mains';
import type { AtlasState } from './state';
import type { ToolSaid } from './types';

type LngLat = readonly [number, number];
type Place = { kind: LetOutKind; at: LngLat };

export const LET_OUT = {
  /** So far outside the edge of a place, m, a click is still on it. */
  beside: 12,
  /** After the last bell they are still coming out for so long, min, so a click has more of them do. */
  after: 20,
  /** So long after its bell the doors open, and those who come out cheer, s. */
  opens: 0.8,
  cheers: 3.4,
  startles: [60, 5],
  /** How far ahead the next one is looked for, days. */
  days: 400,
} as const;

/** The school or the church there: the one whose middle is the nearest for its size. */
export function placeAt(atlas: AtlasState, [lng, lat]: LngLat): Place | undefined {
  const kinds = new Map<number, LetOutKind>([
    [placeCode('school'), 'school'],
    [placeCode('worship'), 'church'],
  ]);
  let best: Place | undefined,
    least = 1;
  for (const { tile, life } of streetsAround(atlas)) {
    const p = lngLatToTile(tile, lng, lat),
      per = metersPerUnit(tile),
      { places } = life;
    for (let i = 0; i < places.length; i += PLACE_STRIDE) {
      const kind = kinds.get(places[i + 2]!),
        [x, y, radius] = [places[i]!, places[i + 1]!, places[i + 3]! * per];
      if (!kind || x < 0 || y < 0 || x >= EXTENT || y >= EXTENT) continue;
      const off = (Math.hypot(x - p.x, y - p.y) * per) / (radius + LET_OUT.beside);
      if (off < least) [best, least] = [{ kind, at: tileToLngLat(tile, { x, y }) }, off];
    }
  }
  return best;
}

const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;
type Calendar = {
  /** The end of what goes on there at a time of a day, and of the first that ends after it. */
  now: (day: number, minutes: number) => boolean;
  ends: (day: number) => readonly number[];
};
/** When a school and a church of this city have people inside, and when those come out. */
export function hoursOf(
  atlas: Pick<AtlasState, 'options' | 'gatherings'>,
  kind: LetOutKind,
): Calendar {
  const { schedules } = atlas.options.cityLife ?? {};
  if (kind === 'church') {
    const starts = (day: number) =>
      (schedules?.worship ?? [])
        .filter(({ weekdays }) => weekdays.includes(weekdayOf(day)))
        .flatMap(({ times }) => times.map(minutesOf))
        .sort((a, b) => a - b);
    return {
      now: (day, at) =>
        starts(day).some((from) => at >= from && at < from + MASS.lasts + LET_OUT.after),
      ends: (day) => starts(day).map((from) => from + MASS.lasts),
    };
  }
  const school = schedules?.school ?? DEFAULT_SCHOOL,
    calendar = atlas.gatherings.file?.calendar,
    [from, to] = [minutesOf(school.in), minutesOf(school.out)];
  const held = (day: number) =>
    hasClasses({ weekday: weekdayOf(day), ...(calendar && { classes: schoolDay(calendar, day) }) }, school); // prettier-ignore
  return {
    now: (day, at) => held(day) && at >= from && at < to + LET_OUT.after,
    ends: (day) => (held(day) ? [to] : []),
  };
}
/** The next time that people come out, from a time of a day on. */
export function nextEnd({ ends }: Calendar, day: number, minutes: number) {
  for (let on = day; on < day + LET_OUT.days; on++)
    for (const at of ends(on)) if (on > day || at > minutes) return { day: on, minutes: at };
  return undefined;
}

/** The day that is shown, or the first one of the month that is picked. */
function shownDay({ day, life }: AtlasState): number {
  const shown = day.folkloreDate.epochDay,
    date = new Date(shown * 86_400_000),
    month = date.getUTCMonth() + 1;
  if (!life.month || life.month === month) return shown;
  return epochDay(date.getUTCFullYear() + +(life.month < month), life.month, 1);
}

export function callLetOut(
  atlas: AtlasState,
  at: LngLat,
  now: number,
  say: (said?: ToolSaid, more?: { moment?: Moment; of?: LetOutKind }) => void,
) {
  const place = placeAt(atlas, at);
  if (!place) return say('none');
  const { kind: of } = place,
    hours = hoursOf(atlas, of),
    day = shownDay(atlas),
    { cityMinutes } = atlas.day,
    today = day === atlas.day.folkloreDate.epochDay;
  if (today && hours.now(day, cityMinutes)) {
    // The map may have only just come here for the click before this one.
    atlas.jumps.waits = undefined;
    letOut(atlas, place, now);
    return say(undefined, { of });
  }
  const next = nextEnd(hours, day, today ? cityMinutes : -1);
  if (!next) return say('none');
  const month = new Date(next.day * 86_400_000).getUTCMonth() + 1,
    real = cityTime(atlas.now(), atlas.zone).month;
  const moment = { ...next, ...(month !== real && { month }) };
  jump(atlas, moment, now, (then) => letOut(atlas, place, then));
  say('jump', { moment, of });
}

/** The bell rings, the doors open, and whoever is out first shows how they like it. */
function letOut(atlas: AtlasState, { kind, at }: Place, now: number) {
  const { answers, modules, jumps, orders } = atlas,
    [lng, lat] = at;
  const bell = kind === 'church' ? answers.bells?.near(streetsAround(atlas), at) : undefined;
  if (bell) answers.touches!.add([modules.touch!.ringBell(bell.at, `building/${bell.id}`)], now);
  atlas.emit('interact', { kind: 'letout', of: kind, ...(bell && { bell: bell.id }), lng, lat });
  atlas.drawDirty = true;
  jumps.later.push(
    {
      from: now + 1000 * LET_OUT.opens,
      does: (then) => orders.add('letout', at, then, kind),
    },
    {
      from: now + 1000 * LET_OUT.cheers,
      does: () =>
        feelAt(
          atlas,
          at,
          kind === 'school' ? ['party', 'happy', 'playful'] : ['happy', 'angelic'],
          ...LET_OUT.startles,
        ),
    },
  );
}
