/**
 * The races of a sports meet, one after another and round again: a sprint down the straight before the
 * stand, once round in lanes, and a relay. Who runs, and who wins, is illustrative. All of it goes by
 * the time since the meet was first looked at, so nothing is kept from one picture to the next.
 */
import { sample } from '../../life/random';
import { clamp } from '../../scenes/stage';
import { lapOf, laneOut, runs, type Oval } from '../../gatherings/oval';

export type RaceKind = 'sprint' | 'lap' | 'relay';
/** How long each takes the fastest, s. */
const PROGRAM: readonly (readonly [RaceKind, number])[] = [
  ['sprint', 13],
  ['lap', 62],
  ['sprint', 13],
  ['relay', 56],
];
/** They come to the start and line up so long before the whistle, and are off the track so long after the last has finished, s. */
export const READY = 10,
  COOL = 11;
/** How much longer the slowest takes. */
const SLOWER = 0.1;
const longOf = ([, lasts]: (typeof PROGRAM)[number]) => READY + lasts * (1 + SLOWER) + COOL;
const ROUND = PROGRAM.reduce((sum, race) => sum + longOf(race), 0);
/** It is looked at from here on: they are about to start. */
const OPENS = READY - 3.5;

export type Race = {
  kind: RaceKind;
  /** The how manieth it is, always another number. */
  n: number;
  /** Since the whistle, s; before it, less than 0. */
  time: number;
  lasts: number;
};
export function raceAt(looked: number): Race {
  const at = looked + OPENS;
  let left = at % ROUND;
  let i = 0;
  while (left >= longOf(PROGRAM[i]!) && i < PROGRAM.length - 1) left -= longOf(PROGRAM[i++]!);
  const [kind, lasts] = PROGRAM[i]!;
  return { kind, lasts, n: Math.floor(at / ROUND) * PROGRAM.length + i, time: left - READY };
}

/** How long the runner in a lane takes, s: one of them is the fastest. */
export function finishOf({ n, lasts }: Race, lane: number, lanes: number) {
  return lasts * (1 + (SLOWER * placeOf(n, lane, lanes)) / Math.max(1, lanes - 1));
}
/** 0 for the winner. */
export function placeOf(n: number, lane: number, lanes: number) {
  const own = sample(n & 0xffff, lane, 701);
  let place = 0;
  for (let i = 0; i < lanes; i++) if (i !== lane && sample(n & 0xffff, i, 701) < own) place++;
  return place;
}
/** Who wins it. */
export const winnerOf = (n: number, lanes: number) =>
  Array.from({ length: lanes }, (_, lane) => lane).find((lane) => !placeOf(n, lane, lanes))!;

/** How much of the way is behind them, 0-1: from standing still to their pace, and never quite level with the others. */
function shareOf(race: Race, lane: number, takes: number) {
  const x = clamp(race.time / takes);
  const start = 1.3 / takes;
  const even = (x - start * (1 - Math.exp(-x / start))) / (1 - start * (1 - Math.exp(-1 / start)));
  const own = sample(race.n & 0xffff, lane, 703) - 0.5;
  return clamp(even + 0.07 * own * Math.sin(Math.PI * x) * Math.min(1, 6 * x));
}

/** One on the track: where, m of the complex, the way they face, and how they are. */
export type Runner = {
  lane: number;
  x: number;
  y: number;
  angle: number;
  does: 'walks' | 'waits' | 'runs' | 'done';
  /** How far they have come, m. */
  gone: number;
};
/** Where those who go to the start and leave the track come from and go to: so far in from its inner edge, m. */
const INFIELD = 9;
const WALK = 2.4;

/** How far it is from the start to the finish, m, and how far before the finish line it starts in a lane. */
export function courseOf(oval: Oval, kind: RaceKind) {
  return kind === 'sprint' ? 2 * oval.half - 2 : lapOf(oval, laneOut(oval, 0));
}

/**
 * All that there is of a race, in so many `lanes` of the oval, spread over all of its own. `each` is
 * called with the same object every time.
 */
export function runnersOf(
  oval: Oval,
  side: 1 | -1,
  race: Race,
  lanes: number,
  each: (runner: Runner) => void,
) {
  const long = courseOf(oval, race.kind);
  const inner = oval.radius - oval.ring;
  const runner: Runner = { lane: 0, x: 0, y: 0, angle: 0, does: 'runs', gone: 0 };
  for (let lane = 0; lane < lanes; lane++) {
    const out = laneOut(oval, Math.floor(((lane + 0.5) * oval.lanes) / lanes));
    const lap = lapOf(oval, out);
    const takes = finishOf(race, lane, lanes);
    /** So far into the race, and so far `off` the lane, m. */
    const put = (d: number, off: number, does: Runner['does']) => {
      const { x, y, angle } = runs(oval, side, out, lap - long + d);
      const inward = angle - Math.PI / 2;
      runner.x = x + off * Math.cos(inward);
      runner.y = y + off * Math.sin(inward);
      // They walk across it, out to their lanes and in again.
      runner.angle = does !== 'walks' ? angle : race.time < 0 ? inward + Math.PI : inward;
      Object.assign(runner, { lane, does, gone: d });
      each(runner);
    };
    const way = out - inner + INFIELD;
    /** How far off the lane whoever walks to it or from it is, `in_` s from it; nothing of them farther in. */
    const walks = (d: number, from: number) => {
      const off = from * WALK;
      if (off < way) put(d, Math.max(0, off), off > 0 ? 'walks' : 'waits');
    };
    const { time } = race;
    if (race.kind !== 'relay') {
      if (time < 0) walks(0, -time - 3);
      else if (time < takes) put(long * shareOf(race, lane, takes), 0, 'runs');
      else {
        // They run out, stand a moment to get their breath, and walk off.
        const past = time - takes;
        const on = 7 * (1 - Math.exp(-past));
        if (past < 3) put(long + on, 0, past < 1.6 ? 'runs' : 'done');
        else walks(long + on, past - 3);
      }
      continue;
    }
    // Four of each team: one runs, and the others wait for them or have handed over.
    const d = time < 0 ? 0 : long * shareOf(race, lane, takes);
    const leg = Math.min(3, Math.floor((4 * d) / long));
    for (let own = 0; own < 4; own++) {
      const from = (own * long) / 4;
      const until = from + long / 4;
      if (time < 0) walks(from, -time - 3 + own * 0.4);
      else if (own > leg) put(from, 0, 'waits');
      else if (own === leg && time < takes) put(d, 0, 'runs');
      else {
        // About when they handed over, by how far the team has come since.
        const past =
          time < takes ? ((d - until) / long) * takes : time - takes + ((3 - own) * takes) / 4;
        if (past < 2) put(until + 5 * (1 - Math.exp(-past)), 0.9, 'done');
        else walks(until + 5, past - 2);
      }
    }
  }
}

/** Where, m along the straight, the first of them runs past the stand, or nothing while nobody does. */
export function passing(oval: Oval, side: 1 | -1, race: Race, lanes: number): number | undefined {
  if (race.time < 0) return undefined;
  const lane = winnerOf(race.n, lanes);
  const takes = finishOf(race, lane, lanes);
  if (race.time > takes) return undefined;
  const long = courseOf(oval, race.kind);
  const left = long * (1 - shareOf(race, lane, takes));
  // The straight before the stand is the last of it, and in a race all round most of the first bend is not.
  return left > 2 * oval.half ? undefined : -side * (oval.half - left);
}
