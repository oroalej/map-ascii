/**
 * Where the parties of a camp are at an hour. One comes up each day, sleeps there, goes on to the top
 * before dawn and down again in the morning, while the next is on its way up. All of it is a function
 * of the time: by the city's clock, or round and round at an hour that is only shown.
 */
import type { RuntimeClimb } from '@atlas/shared';
import { sample } from '../../life/random';
import type { Trail } from './trail';

/** A few hikers and their guide; `own` tells one from another. */
export type Group = {
  own: number;
  /** Which of its party it is. */
  nth: number;
  /** All of them, the guide too. */
  people: number;
};
export type Walk = {
  group: Group;
  /** Where the first of them is, m from the foot of the trail, and whether they go up or down it. */
  gone: number;
  way: 1 | -1;
  /** Between which places they walk: whoever has not set out yet, or is there, is not on the trail. */
  from: number;
  to: number;
};
export type Camp = {
  /** Whose tents stand there, how far those are lit, 0-1, and whether anybody is about who could open one. */
  tents: { group: Group; lit: (tent: number) => number; home: boolean }[];
  /** Who is there and up. */
  up: Some[];
  walks: Walk[];
  /** Who is at the top. */
  top: Some[];
};
/** Those of a group who are at a place already, or still: they come and leave one behind the other. */
export type Some = { group: Group; has: (nth: number) => boolean };
export type When = {
  /** What the clock shows, minutes past midnight, and the day, since 1970-01-01. */
  minutes: number;
  date: number;
  /** The same in s, while that clock runs. */
  clock?: number | undefined;
  /** Seconds that only ever go on. */
  time: number;
  /** How many of those the small hours have been shown for, while the clock stands still in them. */
  shown?: number;
};

/** They are up so many minutes before they set out for the top; a group sets out so many after the one before. */
const WAKES = 45,
  APART = 3;
/** They go into their tents one by one from then on, and come out of them one by one so long after the first light there; and they pack up so long before the way down: minutes. */
const EVENING = { to: 22 * 60 + 2, takes: 18 } as const,
  PACKS = 14,
  RISES = { after: 15, takes: 9 } as const;
/** The lights in the tents go out one after another from then on, for so many minutes. */
const BED = { from: 22 * 60 + 5, takes: 55 } as const;
/** An hour that is only shown has whoever is on the way walk on at this pace, m/s. */
const PACE = 0.6;
/**
 * And the small hours in short: s of sleep, of getting up, at the top, and of leaving there one by one, and so many m from one group
 * to the next. A second round of them is half of it ahead, so there is always somebody on the trail.
 */
const SHORT = { rounds: 2, sleeps: 6, wakes: 40, top: 60, leaves: 30, behind: 10 } as const;
/** How far apart they walk one behind the other, m. */
export const FILE = 2.7;
/** How far behind the first of a group its last is. */
const tailOf = ({ people }: Group) => (people - 1) * FILE + 1.5;
/** Where somebody of a group is on its way, m from the foot of the trail; the guide is number 0. */
export const goneOf = ({ group, gone, way }: Walk, nth: number) =>
  gone - way * (nth * FILE + 0.7 * (1 + Math.sin(gone * 0.21 + group.own * 16 + nth)));
/** On its way a group rests now and then: so many times, and how much slower than ever it is then, 0-1. */
const RESTS = { times: 14, slower: 0.8 } as const;
/** Fewer come on a weekday: this share of its parties is one group only. */
const ALONE = 0.4;

const clamp = (at: number) => Math.min(1, Math.max(0, at));
/** 0-1 at an uneven pace. */
const uneven = (share: number) => {
  const turn = 2 * Math.PI * RESTS.times;
  return share - (RESTS.slower / turn) * Math.sin(turn * share);
};

/** The groups of the party that comes up on a day. */
export function partyOf({ groups, each }: RuntimeClimb, date: number): Group[] {
  const weekday = (date + 4) % 7;
  const full = weekday === 0 || weekday >= 5;
  const count = !full && groups > 1 && sample(date, 0, 811) < ALONE ? 1 : groups;
  return Array.from({ length: count }, (_, nth) => {
    const own = date * 8 + nth;
    const least = Math.ceil(0.6 * each);
    const hikers = least + Math.floor(sample(own, 1, 811) * (each - least + 1));
    return { own, nth, people: hikers + 1 };
  });
}
/** Two sleep in a tent. */
export const tentsOf = ({ people }: Group) => Math.ceil(people / 2);

export function campAt(climb: RuntimeClimb, trail: Trail, when: When): Camp {
  const { hours } = climb;
  const { date, clock, time } = when;
  const minutes = clock === undefined ? when.minutes : clock / 60;
  const camp: Camp = { tents: [], up: [], walks: [], top: [] };
  const [foot, middle, top] = [0, trail.camp, trail.length];

  /** How far a group has come on a leg: under 0 before it sets out, and from 1 on once it is there. */
  const shareOf = (
    [from, to]: readonly [number, number],
    nth: number,
    of: number,
    long: number,
  ) => {
    if (clock !== undefined)
      return (minutes - from - APART * nth) / Math.max(1, to - from - APART * (of - 1));
    const share = (minutes - from) / (to - from);
    if (share < 0 || share >= 1) return share;
    return (share + nth / of + (time * PACE) / long) % 1;
  };
  const walk = (group: Group, share: number, from: number, to: number) => {
    const done = clock === undefined ? share : uneven(share);
    const way = to > from ? 1 : -1;
    // Until the last of them is there.
    const gone = from + (to - from + way * tailOf(group)) * done;
    return send(camp, { group, from, to, gone, way });
  };
  const all = (group: Group): Some => ({ group, has: () => true });

  // Who came up the day before.
  const before = partyOf(climb, date - 1);
  if (minutes < hours.down[1] + APART)
    for (const group of before) {
      const { nth } = group;
      if (clock === undefined && minutes < hours.climb[1]) {
        inShort(climb, camp, group, when.shown ?? time, [middle, top]);
        continue;
      }
      const of = before.length;
      const climbs = shareOf(hours.climb, nth, of, top - middle);
      const back = shareOf(hours.back, nth, of, top - middle);
      const down = shareOf(hours.down, nth, of, middle);
      if (down >= 1) continue;
      if (down >= 0) {
        camp.up.push(walk(group, down, middle, foot).left);
        continue;
      }
      const wakes = hours.climb[0] - WAKES;
      if (minutes < hours.down[0] - PACKS)
        camp.tents.push({
          group,
          home: climbs < 0 || back >= 1,
          // Each has a light on a few minutes after the first, until they are off.
          lit: (tent) =>
            climbs < 0 ? clamp((minutes - wakes - 9 * sample(group.own, tent, 812)) / 0.3) : 0,
        });
      if (climbs < 0) {
        const rises = (nth: number) => RISES.after + RISES.takes * sample(group.own, nth, 818);
        camp.up.push({ group, has: (nth) => minutes > wakes + rises(nth) });
      } else if (climbs < 1) {
        const { left, there } = walk(group, climbs, middle, top);
        camp.up.push(left);
        camp.top.push(there);
      } else if (back < 0) camp.top.push(all(group));
      else if (back < 1) {
        const { left, there } = walk(group, back, top, middle);
        camp.top.push(left);
        camp.up.push(there);
      } else camp.up.push(all(group));
    }

  // And who comes up on this one.
  if (minutes >= hours.up[0]) {
    const party = partyOf(climb, date);
    for (const group of party) {
      const up = shareOf(hours.up, group.nth, party.length, middle);
      if (up < 0) continue;
      if (up < 1) {
        const { there } = walk(group, up, foot, middle);
        // While the clock stands still they never get to pitch their tents.
        if (clock !== undefined) camp.up.push(there);
        continue;
      }
      camp.tents.push({
        group,
        home: true,
        lit: (tent) => clamp((BED.from + BED.takes * sample(group.own, tent, 813) - minutes) / 0.3),
      });
      const stays = (nth: number) => EVENING.to + EVENING.takes * sample(group.own, nth, 818);
      camp.up.push({ group, has: (nth) => minutes < stays(nth) });
    }
  }
  return camp;
}

/** Puts a group on its way, and says who has not left yet where it comes from, and who is there already. */
function send(camp: Camp, walk: Walk): { left: Some; there: Some } {
  const { group, way, from, to } = walk;
  camp.walks.push(walk);
  return {
    left: { group, has: (nth) => way * (goneOf(walk, nth) - from) <= 0 },
    there: { group, has: (nth) => way * (goneOf(walk, nth) - to) >= 0 },
  };
}

/** The small hours as somebody sees them who has picked one: they get up, light their lamps and set out one behind the other. */
function inShort(
  { groups, each }: RuntimeClimb,
  camp: Camp,
  group: Group,
  time: number,
  [from, to]: readonly [number, number],
) {
  const { rounds, sleeps, wakes, top, leaves, behind } = SHORT;
  const apart = (each + 1) * FILE + behind;
  const way = to - from + tailOf(group);
  const long = sleeps + wakes + (to - from + groups * apart) / PACE + top;
  let since: number | undefined;
  for (let round = 0; round < rounds; round++) {
    const at = (time + (long * round) / rounds) % long;
    const gone = (at - sleeps - wakes) * PACE - group.nth * apart;
    if (gone < 0) since = Math.max(since ?? 0, at - sleeps);
    else if (gone < way) {
      const { left, there } = send(camp, { group, gone: from + gone, way: 1, from, to });
      camp.up.push(left);
      camp.top.push(there);
    } else camp.top.push({ group, has: (nth) => at < long - leaves * sample(group.own, nth, 818) });
  }
  camp.tents.push({
    group,
    home: since !== undefined,
    lit: (tent) =>
      since === undefined ? 0 : clamp((since - 14 * sample(group.own, tent, 812)) / 0.6),
  });
  if (since !== undefined) {
    const up = since;
    camp.up.push({ group, has: (nth) => up > wakes * (0.45 + 0.4 * sample(group.own, nth, 818)) });
  }
}
