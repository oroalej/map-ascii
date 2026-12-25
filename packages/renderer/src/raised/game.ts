/**
 * A game under the roof of a covered court (SPEC.md §4), worked out from the clock alone: one team brings
 * the ball up, passes it round, and shoots; whoever gets it goes the other way. So it is the same however
 * often it is looked at, and nothing of it is kept.
 */
import { walkFlap } from '../life/people';
import { sample } from '../life/random';
import type { East } from './layout';

export const GAME = {
  /** How long a team has the ball, s, and what of that goes into running up the court. */
  lasts: 11,
  runs: 0.42,
  /** Each has somebody to guard, this much of the way between them and the ring. */
  guards: 0.22,
  /** When it is passed, and shot, as shares of that time; how long a pass and a shot are in the air, s; how long one that went in falls. */
  passes: [0.5, 0.62, 0.72],
  shot: 0.82,
  air: { pass: 0.55, shot: 0.95, falls: 0.45 },
  /** How high a dribble comes, the hands are, and how much higher than those a pass and a shot go, m. */
  bounce: 0.95,
  hands: 1.25,
  arcs: { pass: 0.5, shot: 2.6 },
  beats: 1.7,
  /** Of so many shots so many go in. */
  scores: 0.46,
  stride: 0.95,
} as const;

/** Where they stand once they are up the court: how far from the line under the ring, and to which side, as shares. */
const SPOTS: readonly East[] = [
  [0.62, 0.05],
  [0.42, -0.72],
  [0.4, 0.74],
  [0.16, -0.5],
  [0.14, 0.46],
];
const TAGS = { along: 1, across: 2, hands: 3, scores: 7, sways: 8 } as const;

export type Player = { at: East; faces: East; flap: number; team: 0 | 1; hasBall: boolean };
export type Moment = {
  players: readonly Player[];
  ball: { at: East; high: number };
  /** How often it has hit the floor so far in this one, and whether it has just gone in. */
  bounces: number;
  scored: boolean;
  /** Which time a team has the ball. */
  turn: number;
};

const ease = (t: number) => {
  const at = Math.max(0, Math.min(1, t));
  return at * at * (3 - 2 * at);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: East, b: East, t: number): East => [mix(a[0], b[0], t), mix(a[1], b[1], t)];

/** The game `time` s in, on a court half as long and wide as `half`, with so many on a side. */
export function gameAt(time: number, [long, wide]: East, side: number, seed: number): Moment {
  const turn = Math.floor(time / GAME.lasts),
    gone = time / GAME.lasts - turn;
  const dice = (of: number, tag: number) => sample(seed + of, tag, 0x6a11);
  /** Which way a team goes that has the ball then. */
  const wayOf = (of: number) => (of & 1 ? 1 : -1);
  const spot = (of: number, team: 0 | 1, one: number): East => {
    const way = wayOf(of),
      attacks = (of & 1) === team;
    const [far, aside] = SPOTS[one % SPOTS.length]!;
    const off = (tag: number) => dice(of * 16 + one, tag) - 0.5;
    const at: East = [
      way * long * (1 - Math.max(0.12, far + 0.16 * off(TAGS.along)) * 0.95),
      wide * Math.max(-0.88, Math.min(0.88, aside + 0.3 * off(TAGS.across))),
    ];
    if (attacks) return at;
    const guarded = between(at, [way * long * 0.92, 0], GAME.guards);
    return [guarded[0] + way * 0.5, guarded[1]];
  };
  const ran = ease(gone / GAME.runs);
  const place = (team: 0 | 1, one: number) => {
    const [from, to] = [spot(turn - 1, team, one), spot(turn, team, one)];
    // On their toes all the while.
    const sway = 0.35 * Math.sin(time * 1.6 + one * 2.1 + team) * ran;
    const at = between(from, to, ran);
    return { from, to, at: [at[0] + 0.5 * sway, at[1] + sway] as East };
  };
  const team = (turn & 1) as 0 | 1;
  /** Who has it before each pass and then shoots. */
  const hands = [0, ...GAME.passes].map((_, i) => Math.floor(dice(turn * 16 + i, TAGS.hands) * side)); // prettier-ignore
  hands[0] = 0;
  for (let i = 1; i < hands.length; i++) if (hands[i] === hands[i - 1]) hands[i] = (hands[i]! + 1) % side; // prettier-ignore
  const passed = GAME.passes.filter((at) => gone >= at).length;
  const shoots = gone >= GAME.shot,
    scored = dice(turn, TAGS.scores) < GAME.scores;
  const holder = hands[passed]!;
  const ring: East = [wayOf(turn) * (long - 1.6), 0];

  const players: Player[] = [];
  for (const own of [0, 1] as const)
    for (let one = 0; one < side; one++) {
      const { from, to, at } = place(own, one);
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]],
        far = Math.hypot(dx, dy);
      const runs = ran > 0.02 && ran < 0.97 && far > 1;
      players.push({
        at,
        faces: runs ? [dx / far, dy / far] : [0, 0],
        flap: walkFlap(runs ? ran * far : 0, GAME.stride),
        team: own,
        hasBall: own === team && one === holder && !shoots,
      });
    }
  const whoHas = (one: number) => place(team, one).at;
  const { air, arcs, bounce, hands: high, beats } = GAME;
  const flies = (since: number, lasts: number) => ((gone - since) * GAME.lasts) / lasts;
  let ball: Moment['ball'];
  if (shoots) {
    const t = flies(GAME.shot, air.shot),
      from = whoHas(holder);
    if (t < 1)
      ball = {
        at: between(from, ring, t),
        high: mix(high + 0.7, 3.05, t) + arcs.shot * 4 * t * (1 - t),
      };
    else {
      // It falls through, or off the rim, to whoever brings it back.
      const next = place((1 - team) as 0 | 1, 0).at;
      const left = ((1 - GAME.shot) * GAME.lasts - air.shot) / 1;
      const s = Math.min(1, ((t - 1) * air.shot) / left);
      const falls = Math.min(1, ((t - 1) * air.shot) / air.falls);
      const hops = Math.abs(Math.cos(s * Math.PI * 2.5)) * (1 - s);
      ball = {
        at: between(ring, next, ease(s)),
        high: falls < 1 ? mix(3.05, 0.2, falls * falls) : mix(0.15 + 1.1 * hops, high, ease((s - 0.75) * 4)), // prettier-ignore
      };
    }
  } else {
    const since = passed ? GAME.passes[passed - 1]! : 0;
    const t = passed ? flies(since, air.pass) : 1;
    if (t < 1)
      ball = {
        at: between(whoHas(hands[passed - 1]!), whoHas(holder), t),
        high: high + arcs.pass * 4 * t * (1 - t),
      };
    else {
      const at = whoHas(holder);
      const by = Math.abs(Math.cos(time * beats * Math.PI));
      ball = { at: [at[0] + wayOf(turn) * 0.45, at[1] + 0.25], high: 0.12 + bounce * by };
    }
  }
  return {
    players,
    ball,
    bounces: Math.floor(time * beats + 0.5),
    scored: scored && shoots && flies(GAME.shot, air.shot) >= 1,
    turn,
  };
}
