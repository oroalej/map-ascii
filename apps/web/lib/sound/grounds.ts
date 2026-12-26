/** What the places in view sound like: homes, schools, churches, markets, shops and pitches. */
import type { Surroundings } from '@atlas/renderer';
import {
  DEFAULT_SCHOOL,
  DEFAULT_SHOPS,
  minutesOf,
  placeShare,
  type LifeSchedules,
  type RuntimeCityLife,
  type RuntimeLifeSounds,
  type SchoolSchedule,
  shoppersAt,
  type StallRow,
} from '@atlas/shared';
import type { Air } from './air';
import type { LoopName, ShotName } from './synth';
import { carryOf } from './carry';
import { bellsAt, Mass, sinceService, type Rite } from './mass';
import { around, clamp, closeness, fade, hearFrom, inHours, ramp, share, spread } from './view';

/** A place from the city pack, found on the map. */
export type Site = { id: string; lng: number; lat: number };
/** The markets, when they are open, and how full their streets are by the hour, if the pack says so. */
type Markets = {
  sites: readonly Site[];
  hours: { from: number; to: number };
  crowds?: readonly Pick<StallRow, 'hours' | 'shoppers'>[] | undefined;
};
/** What the city pack says about the places in it. */
export type LocalGrounds = Pick<RuntimeLifeSounds, 'videoke'> &
  Pick<RuntimeCityLife, 'rhythm' | 'rhythm_days'> & {
    schedules?: LifeSchedules | undefined;
    churches?: readonly Site[];
    /** The service that is listened to, from one look at the map to the next. */
    mass?: Mass;
    markets?: Markets;
  };

const SHOPS = ['building_daytime', 'building_market', 'building_station'] as const;
/** How loud it is from inside a bar beside a house's, how far that carries, m, and how near it seems through a wall. */
const BAR = { level: 0.75, carries: 70, muffled: 0.45 } as const;
/** Seconds of singing, then of rest, at a videoke. */
const SONGS = [58, 240] as const;
/** At the consecration. */
const ALTAR_BELLS_A_MINUTE = 6;
/** A church full of people is never quite still. */
const COUGHS_A_MINUTE = 1.5;
/** From this many shops per square kilometer on, a view is a commercial center. */
const CENTER_SHOPS = 40;

/** 1 while the singers of `[sing, rest]` sing, `seconds` into the sound. */
const singing = ([sing, rest]: readonly [number, number], seconds: number) =>
  seconds % (sing + rest) < sing ? 1 : 0;

/** How near the nearest of these is to one who hears `reach` meters, 0-1, and on which side. */
function nearest(s: Surroundings, reach: number, sites: readonly Pick<Site, 'lng' | 'lat'>[] = []) {
  let best = { level: 0, pan: 0 };
  for (const site of sites) {
    const from = hearFrom(s, site);
    const level = closeness(from, reach);
    if (level > best.level) best = { level, pan: from.pan };
  }
  return best;
}

/** How residential the view is, 0-1: houses, and few shops among them. */
export function homely(s: Surroundings) {
  const houses = share(s, ['building']);
  const halls = houses / (houses + 3 * share(s, SHOPS));
  return houses && Math.sqrt(clamp(3 * houses)) * halls * ramp(CENTER_SHOPS, 0, s.shops);
}

/** How full a school's yard and its classrooms are, 0-1: before and after classes, and at breaks. */
export function schoolDay(
  { minutes, weekday }: Pick<Surroundings, 'minutes' | 'weekday'>,
  school: SchoolSchedule = DEFAULT_SCHOOL,
) {
  if (!school.weekdays.includes(weekday)) return { yard: 0, lesson: 0 };
  const from = minutesOf(school.in);
  const to = minutesOf(school.out);
  // An impression of a school day: a short break in the morning, and an hour at midday.
  const recess = from + (to - from) / 4;
  const midday = (from + to) / 2;
  const breaks = Math.max(
    around(minutes, recess, recess + 20, 5),
    around(minutes, midday - 30, midday + 30, 5),
  );
  const gates = Math.max(around(minutes, from - 40, from, 10), around(minutes, to, to + 40, 20));
  const inside = minutes >= from && minutes < to ? 1 : 0;
  return { yard: Math.max(gates, breaks, 0.12 * inside), lesson: inside * (1 - breaks) };
}

/** The nearest listed church, and for how long a service has been on there: never in a replay. */
function atChurch(s: Surroundings, { churches, schedules }: LocalGrounds) {
  const church = nearest(s, carryOf('hymn'), churches);
  return { church, since: church.level && !s.replay ? sinceService(s, schedules) : undefined };
}

const open = ({ from, to }: { from: number; to: number }, hour: number) =>
  from < to ? around(hour, from, to, 0.5) : inHours({ from, to }, hour) ? 1 : 0;

/** Whether the markets are open, and how full they are, 0-1. */
function marketDay(markets: Markets | undefined, minutes: number) {
  if (!markets) return { opens: 0, full: 0 };
  const { hours, crowds } = markets;
  const full = crowds?.length ? Math.max(...crowds.map((of) => shoppersAt(of, minutes))) : 1;
  return { opens: open(hours, minutes / 60), full };
}

function shopsOpen(hour: number, { open: from, close } = DEFAULT_SHOPS) {
  return open({ from: minutesOf(from) / 60, to: minutesOf(close) / 60 }, hour);
}

/** The loops of the places in view: how loud, 0-1, and from which side. */
export function groundLoops(
  s: Surroundings,
  local: LocalGrounds,
  air: Air,
  seconds: number,
): [LoopName, level: number, pan: number, near?: number, turn?: Rite['turn']][] {
  // Another year has its own towns, but not today's radios, classes, services and shops.
  if (s.past) return [];
  const hour = s.minutes / 60;
  const { schedules, videoke } = local;
  const close = ramp(15, 18.5, s.zoom);
  // No radio, no videoke and no mall without power.
  const homes = s.dark ? 0 : close * homely(s);
  const houses = spread(s, ['building']).pan;
  const school = spread(s, ['building_school']);
  const campus = close * Math.sqrt(clamp(6 * school.share));
  const { yard, lesson } = schoolDay(s, schedules?.school);
  const { church, since } = atChurch(s, local);
  const { mass = new Mass() } = local;
  if (since === undefined) mass.leave();
  const rite = since === undefined ? undefined : mass.step(since, s.month, seconds);
  const market = nearest(s, carryOf('market'), local.markets?.sites);
  const { opens, full } = marketDay(local.markets, s.minutes);
  const mall = spread(s, ['building_market']);
  const service: ReturnType<typeof groundLoops> = rite
    ? [[rite.name, close * fade(church.level), church.pan, church.level, rite.turn]]
    : [];
  const songs = singing(SONGS, seconds);
  // Where people sit outside, the nearest bar has it going behind its walls (nightlife/). Elsewhere one
  // house in the neighborhood has the machine out, and keeps it down during a service; the next singer
  // is on the other side.
  const bar = nearest(s, BAR.carries, s.places.filter(({ kind }) => kind === 'karaoke')); // prettier-ignore
  const house = videoke && inHours(videoke.hours, hour) && since === undefined ? homes : 0;
  const inside = BAR.level * close * fade(bar.level);
  const sung: ReturnType<typeof groundLoops>[number] =
    inside > house
      ? ['videoke', inside * songs, bar.pan, BAR.muffled * bar.level]
      : ['videoke', house * songs, Math.floor(seconds / (SONGS[0] + SONGS[1])) % 2 ? 0.5 : -0.6];
  const indoors = s.dark ? 0 : Math.sqrt(clamp(4 * mall.share)) * (1 - market.level);
  return [
    ...service,
    ['homes', homes, houses],
    sung,
    ['schoolyard', campus * yard * (1 - 0.85 * air.rain), school.pan],
    ['lesson', campus * lesson, school.pan],
    ['market', close * fade(market.level) * (0.55 + 0.45 * full) * opens, market.pan, market.level],
    ['mall', ramp(16, 19, s.zoom) * indoors * shopsOpen(hour, schedules?.shops), mall.pan],
  ];
}

/** What may be heard now and then from the places in view: how often, how loud and where. */
export function groundCalls(
  s: Surroundings,
  local: LocalGrounds,
  air: Air,
): { name: ShotName; perMinute: number; level: number; pan: number | null }[] {
  const hour = s.minutes / 60;
  const { schedules } = local;
  const close = ramp(15.5, 18.5, s.zoom);
  const homes = homely(s);
  const dry = 1 - air.rain;
  const awake = 1 - air.late;
  const meals = Math.max(around(hour, 5.5, 7), around(hour, 11, 12.5), around(hour, 17.5, 19.5));
  // Children are out after school, and all day when there is none.
  const { weekdays, out } = schedules?.school ?? DEFAULT_SCHOOL;
  const free = weekdays.includes(s.weekday) ? minutesOf(out) / 60 : 8;
  const play = around(hour, free + 0.5, 18, 0.5) * dry;
  const market = nearest(s, carryOf('vendorCall'), local.markets?.sites);
  const { opens, full } = marketDay(local.markets, s.minutes);
  const pitch = spread(s, ['pitch']);
  const clock = { minutes: s.minutes, weekday: s.weekday };
  const shops = shopsOpen(hour, schedules?.shops);
  // Nobody cooks in a brownout, and no loudspeaker chimes.
  const power = s.dark ? 0 : 1;
  const station = spread(s, ['building_station']);
  const mall = spread(s, ['building_market']);
  const { church, since } = atChurch(s, local);
  const trees = Math.sqrt(clamp(3 * spread(s, ['trees', 'tree', 'tree_crown']).share));
  const home: ReturnType<typeof groundCalls> = [
    {
      name: 'broom',
      perMinute: homes * dry * (4 * air.dawn + 1.2 * air.dusk),
      level: close,
      pan: null,
    },
    {
      name: 'pots',
      perMinute: power * homes * awake * (0.3 + 2.5 * meals),
      level: close,
      pan: null,
    },
    { name: 'kids', perMinute: homes * 3 * play, level: close, pan: null },
    {
      name: 'laugh',
      perMinute: homes * awake * (0.4 + 0.8 * around(hour, 18, 21.5)),
      level: close,
      pan: null,
    },
    { name: 'baby', perMinute: homes * (0.1 + 0.2 * awake), level: close, pan: null },
    // The laundry in the morning, and the dishes after a meal.
    {
      name: 'pour',
      perMinute: homes * (dry * around(hour, 6, 10) + 0.8 * meals),
      level: close,
      pan: null,
    },
    // Someone is always building something, but not on a Sunday.
    {
      name: 'saw',
      perMinute: s.weekday
        ? homes * 0.5 * dry * Math.max(around(hour, 8, 11.5), around(hour, 13.5, 16.5))
        : 0,
      level: close,
      pan: null,
    },
    // The eaves and the trees, once the rain is over; and a gust shakes a shower off the trees.
    {
      name: 'drip',
      perMinute: (7 * Math.sqrt(homes) + 24 * trees * (1 + 3 * air.gust)) * dry * s.wet,
      level: close,
      pan: null,
    },
  ];
  if (s.past) return home;
  return [
    ...home,
    {
      name: 'vendorCall',
      perMinute: 7 * market.level * opens * (0.35 + 0.65 * full) * (1 - 0.7 * air.rain),
      level: close * fade(market.level),
      pan: market.pan,
    },
    {
      name: 'whistle',
      perMinute: 2.5 * dry * placeShare('pitch', clock, local) * Math.sqrt(clamp(4 * pitch.share)),
      level: close,
      pan: pitch.pan,
    },
    {
      name: 'handbells',
      perMinute: since !== undefined && bellsAt(since) ? ALTAR_BELLS_A_MINUTE : 0,
      level: close * fade(church.level),
      pan: church.pan,
    },
    {
      name: 'cough',
      perMinute: since === undefined ? 0 : COUGHS_A_MINUTE,
      level: close * fade(church.level),
      pan: church.pan,
    },
    {
      name: 'chime',
      perMinute: 1.2 * power * awake * Math.sqrt(clamp(20 * station.share)),
      level: close,
      pan: station.pan,
    },
    {
      name: 'chime',
      perMinute: 0.6 * power * shops * Math.sqrt(clamp(4 * mall.share)) * (1 - market.level),
      level: 0.6 * close,
      pan: mall.pan,
    },
  ];
}
